/**
 * Consumo fora do padrão e ideias do resumo mensal (S29). Regras fixas, sem IA: cada ideia nasce de um número do mês,
 * então dá para explicar de onde veio e ela não inventa. PURO, testado em resumo-ideias.test.ts.
 */
import type { ItemConsumo, resumoConsumo, resumoEstoque, resumoPedidos } from "./resumo-rules";
import { monthKeyOf } from "./sla";

/** A partir de quantas vezes o normal o consumo chama atenção ("o triplo"). */
export const VEZES_FORA = 3;
/** Muito acima disso, o mais provável é confusão entre pacote e unidade, e não desperdício. */
export const VEZES_UNIDADE = 20;
const MIN_EXCEDENTE = 5; // diferença pequena (2 em vez de 0,5) não vale a conversa
const MIN_BASES = 5; // com menos bases não dá para dizer o que é normal

type Produto = ItemConsumo["produto"];
export type Excesso = {
  base: string;
  produto: Produto;
  qtd: number;
  pessoas: number | null;
  /** Quanto seria o normal para essa base. */
  normal: number;
  vezes: number;
  /** Com o que comparou: a média dos outros meses da própria base, ou as outras bases (por pessoa; franquia, por franquia). */
  motivo: "historico" | "outras";
  /** R$ acima do normal (null = insumo sem custo). */
  valor: number | null;
};

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Bases que consumiram um insumo pelo menos 3 vezes acima do normal no mês, as de maior impacto primeiro. */
export function consumoForaDoPadrao(itens: ItemConsumo[], mes: string): Excesso[] {
  type Obs = { mes: string; base: string; franquia: boolean; produto: Produto; qtd: number; pessoas: number; custo: number | null };
  const obs = new Map<string, Obs>();
  for (const i of itens) {
    if (i.separado <= 0) continue;
    const m = monthKeyOf(i.separadoEm);
    const k = `${m}|${i.base}|${i.produto.code}`;
    const o = obs.get(k) ?? { mes: m, base: i.base, franquia: i.franquia, produto: i.produto, qtd: 0, pessoas: 0, custo: null };
    o.qtd += i.separado;
    o.pessoas = Math.max(o.pessoas, i.pessoas ?? 0);
    o.custo = i.custo ?? o.custo;
    obs.set(k, o);
  }
  const porProduto = new Map<string, Obs[]>();
  for (const o of obs.values()) porProduto.set(o.produto.code, [...(porProduto.get(o.produto.code) ?? []), o]);

  const out: Excesso[] = [];
  for (const o of obs.values()) {
    if (o.mes !== mes) continue;
    const mesmos = porProduto.get(o.produto.code)!;
    const passados = mesmos.filter((x) => x.base === o.base && x.mes < mes);
    let normal: number | null = null;
    let motivo: Excesso["motivo"] = "historico";
    if (passados.length) normal = passados.reduce((s, x) => s + x.qtd, 0) / passados.length;
    else if (o.franquia || o.pessoas > 0) {
      motivo = "outras";
      // Cada outra base conta uma vez só (a média dela), para quem pede sempre não pesar mais.
      const taxas = new Map<string, number[]>();
      for (const x of mesmos) {
        if (x.base === o.base || x.franquia !== o.franquia || (!o.franquia && !x.pessoas)) continue;
        taxas.set(x.base, [...(taxas.get(x.base) ?? []), o.franquia ? x.qtd : x.qtd / x.pessoas]);
      }
      if (taxas.size >= MIN_BASES) normal = mediana([...taxas.values()].map((t) => t.reduce((a, b) => a + b, 0) / t.length)) * (o.franquia ? 1 : o.pessoas);
    }
    if (!normal) continue;
    const vezes = o.qtd / normal;
    if (vezes < VEZES_FORA || o.qtd - normal < MIN_EXCEDENTE) continue;
    out.push({ base: o.base, produto: o.produto, qtd: o.qtd, pessoas: o.pessoas || null, normal, vezes, motivo, valor: o.custo == null ? null : (o.qtd - normal) * o.custo });
  }
  return out.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || b.vezes - a.vezes || a.base.localeCompare(b.base));
}

export type Ideia = {
  tipo: "unidade" | "excesso" | "limite" | "negociar" | "falta" | "corte" | "fila" | "aprovacao" | "separacao" | "urgentes" | "cancelados" | "confirmar" | "semCusto" | "semUso" | "semPlaqueta";
  n: number;
  /** Quem ou o quê a ideia cita (a tela escreve o nome do insumo no idioma). */
  itens?: { base?: string; produto?: string }[];
  valor?: number;
};

/** Uma ação para cada problema do mês: primeiro as que reduzem gasto, depois as que melhoram a operação. */
export function ideias(d: {
  excessos: Excesso[];
  consumo: ReturnType<typeof resumoConsumo>;
  verValores: boolean;
  pedidos: ReturnType<typeof resumoPedidos>;
  emFalta: ReturnType<typeof resumoEstoque>["emFalta"];
  fila: number;
  aConfirmar: number;
  basesSemUso: number;
  /** Bases com ativos sem plaqueta, da que tem mais para a que tem menos. */
  semPlaqueta?: { nome: string; n: number }[];
}): Ideia[] {
  const out: Ideia[] = [];
  const cita = (xs: Excesso[]) => xs.slice(0, 3).map((e) => ({ base: e.base, produto: e.produto.name }));

  const unidade = d.excessos.filter((e) => e.vezes >= VEZES_UNIDADE);
  const excesso = d.excessos.filter((e) => e.vezes < VEZES_UNIDADE);
  if (excesso.length) {
    const valor = d.verValores ? excesso.reduce((s, e) => s + (e.valor ?? 0), 0) : 0;
    out.push({ tipo: "excesso", n: new Set(excesso.map((e) => e.base)).size, itens: cita(excesso), valor: valor > 0 ? valor : undefined });
  }
  if (unidade.length) out.push({ tipo: "unidade", n: unidade.length, itens: cita(unidade) });

  const porProduto = new Map<string, { nome: string; bases: Set<string> }>();
  for (const e of d.excessos) {
    const p = porProduto.get(e.produto.code) ?? { nome: e.produto.name, bases: new Set<string>() };
    p.bases.add(e.base);
    porProduto.set(e.produto.code, p);
  }
  const repetidos = [...porProduto.values()].filter((p) => p.bases.size >= 2).sort((a, b) => b.bases.size - a.bases.size);
  if (repetidos.length) out.push({ tipo: "limite", n: repetidos.length, itens: repetidos.slice(0, 3).map((p) => ({ produto: p.nome })) });

  if (d.verValores && d.consumo.total > 0) {
    const top = [...d.consumo.produtos].sort((a, b) => b.valor - a.valor).slice(0, 3).filter((p) => p.valor > 0);
    const parte = Math.round((100 * top.reduce((s, p) => s + p.valor, 0)) / d.consumo.total);
    if (top.length === 3 && d.consumo.produtos.filter((p) => p.valor > 0).length > 5 && parte >= 50) out.push({ tipo: "negociar", n: parte, itens: top.map((p) => ({ produto: p.name })) });
  }
  if (d.emFalta.length) out.push({ tipo: "falta", n: d.emFalta.length, itens: [...new Set(d.emFalta.map((x) => x.name))].slice(0, 3).map((produto) => ({ produto })) });
  const cortados = d.consumo.produtos.filter((p) => p.bases >= 3 && p.pedido > 0 && p.separado / p.pedido < 0.8).sort((a, b) => a.separado / a.pedido - b.separado / b.pedido);
  if (cortados.length) out.push({ tipo: "corte", n: cortados.length, itens: cortados.slice(0, 3).map((p) => ({ produto: p.name })) });

  if (d.fila >= 5) out.push({ tipo: "fila", n: d.fila });
  const { aprovacao, separacao } = d.pedidos.etapas;
  if (aprovacao.done >= 5 && aprovacao.okPct! < 70) out.push({ tipo: "aprovacao", n: Math.round(aprovacao.okPct!) });
  if (separacao.done >= 5 && separacao.okPct! < 70) out.push({ tipo: "separacao", n: Math.round(separacao.okPct!) });
  const urgentes = d.pedidos.validos ? Math.round((100 * d.pedidos.urgentes) / d.pedidos.validos) : 0;
  if (d.pedidos.validos >= 10 && urgentes > 30) out.push({ tipo: "urgentes", n: urgentes });
  const cancelados = d.pedidos.criados ? Math.round((100 * d.pedidos.cancelados) / d.pedidos.criados) : 0;
  if (d.pedidos.criados >= 10 && cancelados > 15) out.push({ tipo: "cancelados", n: cancelados });
  if (d.aConfirmar >= 3) out.push({ tipo: "confirmar", n: d.aConfirmar });
  if (d.semPlaqueta?.length) out.push({ tipo: "semPlaqueta", n: d.semPlaqueta.reduce((s, b) => s + b.n, 0), itens: d.semPlaqueta.slice(0, 3).map((b) => ({ base: b.nome })) });
  if (d.verValores && d.consumo.semCusto) out.push({ tipo: "semCusto", n: d.consumo.semCusto });
  if (d.basesSemUso >= 5) out.push({ tipo: "semUso", n: d.basesSemUso });
  return out;
}

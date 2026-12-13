/**
 * Resumo mensal em slides (S29): cálculos PUROS, testados em resumo-rules.test.ts.
 *
 * - Pedidos, andamento e agilidade: solicitações CRIADAS no mês.
 * - Consumo: o que o almoxarifado SEPAROU no mês (saiu da prateleira), mesmo que a expedição ainda não tenha
 *   registrado o envio. É a medida que não depende de ninguém confirmar nada depois.
 */
import type { BusinessHours } from "@/lib/sla";
import { deltaPct, monthKeyOf, summarize, type SlaOrder, type Targets } from "./sla";

export type PedidoResumo = SlaOrder & { franquia: boolean };
export type ItemConsumo = {
  base: string;
  franquia: boolean;
  /** Pessoas na base, informado no pedido (franquia não informa). */
  pessoas?: number | null;
  produto: { code: string; name: string; unit: string };
  pedido: number;
  separado: number;
  custo: number | null;
  separadoEm: Date;
};
export type SaldoResumo = { almox: string; produto: { code: string; name: string; unit: string }; fisico: number; reservado: number; custo: number };

const fora = (o: { status: string }) => o.status === "CANCELADA" || o.status === "RECUSADA";
const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Semanas (segunda a domingo) do mês "AAAA-MM", cortadas nas pontas do mês. */
export function semanasDoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const out: { de: string; ate: string }[] = [];
  const chave = (d: number) => `${mes}-${String(d).padStart(2, "0")}`;
  for (let d = 1; d <= ultimo; ) {
    const semana = (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7; // 0 = segunda
    const fim = Math.min(ultimo, d + (6 - semana));
    out.push({ de: chave(d), ate: chave(fim) });
    d = fim + 1;
  }
  return out;
}

export function resumoPedidos(pedidos: PedidoResumo[], mes: string, now: Date, bh: BusinessHours, targets: Targets) {
  const validos = pedidos.filter((o) => !fora(o));
  const bases = new Map<string, number>();
  for (const o of validos) bases.set(o.base.code, (bases.get(o.base.code) ?? 0) + 1);
  return {
    criados: pedidos.length,
    cancelados: pedidos.filter((o) => o.status === "CANCELADA").length,
    recusados: pedidos.filter((o) => o.status === "RECUSADA").length,
    validos: validos.length,
    urgentes: validos.filter((o) => o.priority === "URGENTE").length,
    deFranquia: validos.filter((o) => o.franquia).length,
    aprovados: validos.filter((o) => o.approvedAt).length,
    separados: validos.filter((o) => o.separatedAt).length,
    enviados: validos.filter((o) => o.shippedAt).length,
    recebidos: validos.filter((o) => o.receivedAt).length,
    bases: bases.size,
    porBase: [...bases].map(([base, n]) => ({ base, n })).sort((x, y) => y.n - x.n || x.base.localeCompare(y.base)),
    porSemana: semanasDoMes(mes).map((s) => ({ ...s, n: validos.filter((o) => dia(o.createdAt) >= s.de && dia(o.createdAt) <= s.ate).length, futura: s.de > dia(now) })),
    etapas: summarize(pedidos, now, bh, targets),
  };
}

/** Consumo do mês: total em R$, por base, por produto e a tabela base × produto. Franquias somam numa linha só. */
export function resumoConsumo(itens: ItemConsumo[], mes: string, meses: string[], colunas = 9) {
  const valor = (i: ItemConsumo) => (i.custo == null ? 0 : i.separado * i.custo);
  const doMes = itens.filter((i) => monthKeyOf(i.separadoEm) === mes && i.separado > 0);
  const total = doMes.reduce((s, i) => s + valor(i), 0);

  const porBase = new Map<string, { base: string; franquia: boolean; valor: number; semCusto: number }>();
  const porProduto = new Map<string, { code: string; name: string; unit: string; pedido: number; separado: number; valor: number; semCusto: boolean; bases: Set<string> }>();
  for (const i of doMes) {
    const b = porBase.get(i.base) ?? { base: i.base, franquia: i.franquia, valor: 0, semCusto: 0 };
    b.valor += valor(i);
    if (i.custo == null) b.semCusto += 1;
    porBase.set(i.base, b);
    const p = porProduto.get(i.produto.code) ?? { ...i.produto, pedido: 0, separado: 0, valor: 0, semCusto: false, bases: new Set<string>() };
    p.pedido += i.pedido;
    p.separado += i.separado;
    p.valor += valor(i);
    p.semCusto ||= i.custo == null;
    p.bases.add(i.base);
    porProduto.set(i.produto.code, p);
  }
  const produtos = [...porProduto.values()].map((p) => ({ ...p, bases: p.bases.size })).sort((a, b) => b.bases - a.bases || b.separado - a.separado || a.code.localeCompare(b.code));
  const cols = produtos.slice(0, colunas).map((p) => ({ code: p.code, name: p.name, unit: p.unit }));

  const linha = (xs: ItemConsumo[]) => ({
    qtds: cols.map((c) => xs.filter((i) => i.produto.code === c.code).reduce((s, i) => s + i.separado, 0)),
    outros: new Set(xs.filter((i) => !cols.some((c) => c.code === i.produto.code)).map((i) => i.produto.code)).size,
    valor: xs.reduce((s, i) => s + valor(i), 0),
  });
  const proprias = [...porBase.values()].filter((b) => !b.franquia).map((b) => b.base).sort((a, b) => a.localeCompare(b));
  const franquias = doMes.filter((i) => i.franquia);
  const bases = [...porBase.values()].sort((a, b) => b.valor - a.valor || a.base.localeCompare(b.base));
  return {
    total,
    semCusto: new Set(doMes.filter((i) => i.custo == null).map((i) => i.produto.code)).size,
    bases,
    produtos,
    porMes: meses.map((m) => ({ mes: m, valor: itens.filter((i) => monthKeyOf(i.separadoEm) === m).reduce((s, i) => s + valor(i), 0) })),
    tabela: {
      colunas: cols,
      linhas: proprias.map((base) => ({ base, ...linha(doMes.filter((i) => i.base === base)) })),
      franquias: franquias.length ? { n: new Set(franquias.map((i) => i.base)).size, ...linha(franquias) } : null,
      total: linha(doMes),
    },
  };
}

/** Estoque agora: valor, produtos sem custo e o que está em falta (reservado maior que o físico). */
export function resumoEstoque(saldos: SaldoResumo[]) {
  const comSaldo = saldos.filter((s) => s.fisico > 0);
  return {
    valor: comSaldo.reduce((t, s) => t + s.fisico * Math.max(0, s.custo), 0),
    produtos: comSaldo.length,
    semCusto: comSaldo.filter((s) => s.custo <= 0).length,
    emFalta: saldos
      .filter((s) => s.reservado > s.fisico)
      .map((s) => ({ ...s.produto, almox: s.almox, fisico: s.fisico, reservado: s.reservado, falta: s.reservado - s.fisico }))
      .sort((a, b) => b.falta / b.reservado - a.falta / a.reservado || b.falta - a.falta),
  };
}

export type Ponto = { tipo: "fila" | "confirmar" | "aprovacao" | "separacao" | "concentracao" | "semCusto" | "falta" | "foraDoPadrao" | "semUso" | "cancelados" | "semPlaqueta"; n: number; extra?: string };

/** Pontos de atenção gerados dos números, do mais urgente para o menos. Só entra o que merece conversa. */
export function pontosDeAtencao(d: {
  fila: { n: number; diasMaisAntigo: number };
  aConfirmar: number;
  pedidos: ReturnType<typeof resumoPedidos>;
  consumo: ReturnType<typeof resumoConsumo> | null;
  estoque: ReturnType<typeof resumoEstoque>;
  foraDoPadrao: number;
  basesSemUso: number;
  /** Ativos sem plaqueta agora. */
  semPlaqueta?: number;
}): Ponto[] {
  const out: Ponto[] = [];
  if (d.fila.n) out.push({ tipo: "fila", n: d.fila.n, extra: String(d.fila.diasMaisAntigo) });
  if (d.estoque.emFalta.length) out.push({ tipo: "falta", n: d.estoque.emFalta.length });
  if (d.foraDoPadrao) out.push({ tipo: "foraDoPadrao", n: d.foraDoPadrao });
  const { aprovacao, separacao } = d.pedidos.etapas;
  if (aprovacao.okPct != null && aprovacao.okPct < 70) out.push({ tipo: "aprovacao", n: Math.round(aprovacao.okPct) });
  if (separacao.okPct != null && separacao.okPct < 70) out.push({ tipo: "separacao", n: Math.round(separacao.okPct) });
  const maior = d.consumo?.bases[0];
  if (maior && d.consumo!.total > 0 && d.consumo!.bases.length > 2 && maior.valor / d.consumo!.total > 0.3) out.push({ tipo: "concentracao", n: Math.round((100 * maior.valor) / d.consumo!.total), extra: maior.base });
  if (d.aConfirmar) out.push({ tipo: "confirmar", n: d.aConfirmar });
  if (d.semPlaqueta) out.push({ tipo: "semPlaqueta", n: d.semPlaqueta });
  if (d.consumo?.semCusto) out.push({ tipo: "semCusto", n: d.consumo.semCusto });
  if (d.pedidos.criados >= 5 && d.pedidos.cancelados / d.pedidos.criados > 0.15) out.push({ tipo: "cancelados", n: d.pedidos.cancelados, extra: String(Math.round((100 * d.pedidos.cancelados) / d.pedidos.criados)) });
  if (d.basesSemUso) out.push({ tipo: "semUso", n: d.basesSemUso });
  return out;
}

export const variacao = deltaPct;

/** O cadastro tem o nome em português e chinês juntos: no slide vai só o do idioma de quem apresenta, para caber. */
export function nomeProduto(name: string, locale: string) {
  const zh = name.match(/[㐀-鿿][㐀-鿿\w\s./（）()-]*/)?.[0].trim();
  if (locale === "zh-CN" && zh) return zh;
  let x = name.replace(/[^\x20-ɏ]+/g, " ").replace(/\s+/g, " ").trim();
  for (let antes = ""; antes !== x; ) {
    antes = x;
    x = x.replace(/\b(.{2,}?)\s+\1(?=\s|$)/, "$1"); // "180 ML 180 ML" → "180 ML" (a medida vem repetida do lado chinês)
  }
  return x.replace(/personalizados /i, "").replace(/ rolo com 500 unidades/i, "").replace(/\s\d+$/, (n) => (x.slice(0, -n.length).includes(n.trim()) ? "" : n)).trim() || name;
}

/** Divide as linhas em páginas que cabem no slide, sem deixar uma página com 1 ou 2 linhas sobrando. */
export function paginas<T>(xs: T[], porPagina: number): T[][] {
  if (!xs.length) return [];
  const n = Math.ceil(xs.length / porPagina);
  const tam = Math.ceil(xs.length / n);
  return Array.from({ length: n }, (_, i) => xs.slice(i * tam, (i + 1) * tam)).filter((p) => p.length);
}

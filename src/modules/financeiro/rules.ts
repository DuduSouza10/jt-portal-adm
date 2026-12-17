/**
 * F1 — financeiro dos insumos das franquias (pedido do Diogo, 2026-12-17). Só SPN e em TESTE: as franquias não veem, e nada
 * aqui cria solicitação, mexe no estoque ou cobra. Regras puras, testadas em rules.test.ts.
 */
export const REGIONAL_FINANCEIRO = "SPN";
export type FinStatus = "PENDENTE" | "APROVADO" | "RECUSADO" | "ENVIADO";
export type FinSituacao = "ABERTO" | "FECHADO" | "DESCONTADO";

export type FinConfig = {
  /** % sobre o custo. 0 = preço de custo. */
  taxa: number;
  /** R$ por franquia por mês. 0 = sem limite. */
  limite: number;
};
export const FIN_PADRAO: FinConfig = { taxa: 0, limite: 0 };

/** Contas em centavos: somar reais quebrados acumula erro. */
const centavos = (v: number) => Math.round(Number((v * 100).toFixed(4)));
export const somar = (linhas: { preco: number; quantidade: number }[]) => linhas.reduce((s, l) => s + centavos(l.preco) * l.quantidade, 0) / 100;
export const precoVenda = (custo: number, taxa: number) => Math.max(1, centavos(custo * (1 + taxa / 100))) / 100;

export const numeroFin = (n: number) => `FIN-${String(n).padStart(4, "0")}`;
export const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const mesDe = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
export const mesValido = (m: unknown): m is string => typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
export function mesMais(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export const nomeMes = (mes: string, locale: string) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });

/** Quanto vale o item agora: o enviado; antes dele, o aprovado; antes dele, o pedido. */
export const quantidadeVale = (i: { pedido: number; aprovado: number | null; enviado: number | null }) => i.enviado ?? i.aprovado ?? i.pedido;

/** Passa do limite do mês? Devolve quanto ainda cabe, ou null se cabe tudo. */
export function estouro(limite: number, usado: number, novo: number): number | null {
  return limite > 0 && centavos(usado) + centavos(novo) > centavos(limite) ? Math.max(0, (centavos(limite) - centavos(usado)) / 100) : null;
}

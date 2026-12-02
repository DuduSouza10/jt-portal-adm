/**
 * E31 — modo suporte: Admin/Dev pede para ver o sistema como a pessoa vê; ela libera por um tempo.
 * Regras puras (sem banco), testadas em suporte-rules.test.ts.
 */

/** Quanto tempo a pessoa tem para responder o pedido. */
export const PEDIDO_MINUTOS = 15;
/** Quanto tempo o acesso fica liberado depois que a pessoa aceita. */
export const LIBERADO_MINUTOS = 30;

export type AcessoSuporte = {
  suporteId: string;
  status: "PEDIDO" | "LIBERADO" | "RECUSADO" | "ENCERRADO";
  createdAt: Date;
  expiraEm: Date | null;
};

/** Pedido ainda esperando a resposta da pessoa (passou do prazo = caducou). */
export function pedidoAberto(a: Pick<AcessoSuporte, "status" | "createdAt">, agora: Date): boolean {
  return a.status === "PEDIDO" && agora.getTime() - a.createdAt.getTime() < PEDIDO_MINUTOS * 60_000;
}

/** O acesso vale para quem pediu, enquanto estiver liberado e dentro do prazo. */
export function acessoValido(a: AcessoSuporte, quemVeId: string, agora: Date): boolean {
  return a.status === "LIBERADO" && a.suporteId === quemVeId && !!a.expiraEm && a.expiraEm > agora;
}

/**
 * Quem pode ver como quem: não vale a si mesmo, nem alguém com mais poder do que o suporte
 * (ninguém além de um Dev vê a tela de outro Dev).
 */
export function podeVerComo(suporte: { id: string; permissions: readonly string[] }, alvo: { id: string; permissions: readonly string[]; active: boolean }): boolean {
  if (suporte.id === alvo.id || !alvo.active) return false;
  if (suporte.permissions.includes("*")) return true;
  return !alvo.permissions.includes("*") && alvo.permissions.every((p) => suporte.permissions.includes(p));
}

export const expiraEmDe = (agora: Date) => new Date(agora.getTime() + LIBERADO_MINUTOS * 60_000);

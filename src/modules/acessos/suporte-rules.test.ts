import { describe, expect, it } from "vitest";
import { acessoValido, expiraEmDe, LIBERADO_MINUTOS, pedidoAberto, PEDIDO_MINUTOS, podeVerComo } from "./suporte-rules";

const agora = new Date("2026-12-02T15:00:00Z");
const min = (m: number) => new Date(agora.getTime() + m * 60_000);

describe("modo suporte (E31)", () => {
  it("pedido caduca se a pessoa não responder a tempo", () => {
    expect(pedidoAberto({ status: "PEDIDO", createdAt: min(-1) }, agora)).toBe(true);
    expect(pedidoAberto({ status: "PEDIDO", createdAt: min(-PEDIDO_MINUTOS) }, agora)).toBe(false);
    expect(pedidoAberto({ status: "RECUSADO", createdAt: min(-1) }, agora)).toBe(false);
  });

  it("acesso só vale liberado, para quem pediu e dentro do prazo", () => {
    const a = { suporteId: "adm", status: "LIBERADO" as const, createdAt: min(-5), expiraEm: min(10) };
    expect(acessoValido(a, "adm", agora)).toBe(true);
    expect(acessoValido(a, "outro", agora)).toBe(false);
    expect(acessoValido({ ...a, expiraEm: min(-1) }, "adm", agora)).toBe(false);
    expect(acessoValido({ ...a, status: "ENCERRADO" }, "adm", agora)).toBe(false);
    expect(acessoValido({ ...a, status: "PEDIDO" }, "adm", agora)).toBe(false);
  });

  it("libera por 30 minutos", () => {
    expect(expiraEmDe(agora).getTime() - agora.getTime()).toBe(LIBERADO_MINUTOS * 60_000);
  });

  it("não vê a si mesmo, nem desativado, nem alguém com mais poder", () => {
    const adm = { id: "a", permissions: ["usuarios.ver", "solicitacoes.ver"] };
    expect(podeVerComo(adm, { id: "b", permissions: ["solicitacoes.ver"], active: true })).toBe(true);
    expect(podeVerComo(adm, { id: "a", permissions: [], active: true })).toBe(false);
    expect(podeVerComo(adm, { id: "b", permissions: [], active: false })).toBe(false);
    expect(podeVerComo(adm, { id: "b", permissions: ["*"], active: true })).toBe(false);
    expect(podeVerComo(adm, { id: "b", permissions: ["estoque.movimentar"], active: true })).toBe(false);
    expect(podeVerComo({ id: "d", permissions: ["*"] }, { id: "b", permissions: ["*"], active: true })).toBe(true);
  });
});

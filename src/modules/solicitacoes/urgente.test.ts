import { describe, expect, it } from "vitest";
import { comEstoqueIlimitado, comSaldo, idsComSaldo } from "./queries";
import { letrasDoMotivo, MOTIVO_URGENTE_MIN } from "./rules";
import { criarSchema } from "./schemas";

const pedido = (over: Record<string, string>) => ({ baseId: "b1", priority: "NORMAL", notes: "", itens: JSON.stringify([{ produtoId: "p1", quantity: 2 }]), ...over });
const erro = (r: ReturnType<typeof criarSchema.safeParse>) => (r.success ? null : r.error.issues[0]?.message);

describe("S30: pedido urgente precisa de motivo", () => {
  it("normal continua sem observação", () => {
    expect(criarSchema.safeParse(pedido({})).success).toBe(true);
  });

  it("urgente sem motivo, ou com motivo curto, é recusado", () => {
    expect(erro(criarSchema.safeParse(pedido({ priority: "URGENTE" })))).toMatch(/motivo da urgência/);
    expect(erro(criarSchema.safeParse(pedido({ priority: "URGENTE", notes: "acabou   tudo   " })))).toMatch(/mínimo 15 letras/);
  });

  it("urgente com motivo passa; espaços não contam", () => {
    expect(criarSchema.safeParse(pedido({ priority: "URGENTE", notes: "Acabou o pano de chão ontem" })).success).toBe(true);
    expect(letrasDoMotivo("a b c")).toBe(3);
    expect(MOTIVO_URGENTE_MIN).toBe(15);
  });
});

describe("estoque ilimitado: insumos zerados aparecem para pedir", () => {
  const saldos = { spn: { p1: 0, p2: 5 }, mg: { p1: 0 } };
  it("só na regional ligada", () => {
    const d = comEstoqueIlimitado(saldos, ["spn"], ["p1", "p2", "p3"]);
    expect(idsComSaldo(d)).toEqual({ spn: ["p1", "p2", "p3"], mg: [] });
    expect(comSaldo([{ id: "p1" }, { id: "p3" }], d)).toEqual([{ id: "p1" }, { id: "p3" }]);
    expect(idsComSaldo(comEstoqueIlimitado(saldos, [], ["p1"]))).toEqual({ spn: ["p2"], mg: [] });
  });
});

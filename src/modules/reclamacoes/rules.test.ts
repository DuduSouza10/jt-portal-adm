import { describe, expect, it } from "vitest";
import { mediaNotas, reclamacaoSchema, resumoReclamacoes } from "./rules";

const ok = { nota: "2", assunto: "ATRASO", texto: "O pedido não chegou ainda" };
const erro = (o: object) => {
  const r = reclamacaoSchema.safeParse({ ...ok, ...o });
  return r.success ? null : r.error.issues[0].message;
};

describe("E35: questionário da reclamação", () => {
  it("o mínimo é nota, assunto e o que aconteceu", () => {
    expect(reclamacaoSchema.parse(ok)).toEqual({ nota: 2, assunto: "ATRASO", baseId: null, pedido: null, texto: ok.texto, sugestao: null });
  });
  it("lê o número do pedido nos dois formatos e recusa o resto", () => {
    expect(reclamacaoSchema.parse({ ...ok, pedido: "SOL-000189" }).pedido).toBe(189);
    expect(reclamacaoSchema.parse({ ...ok, pedido: "189" }).pedido).toBe(189);
    expect(erro({ pedido: "abc" })).toMatch(/Número do pedido inválido/);
    expect(erro({ pedido: "0" })).toMatch(/Número do pedido inválido/);
  });
  it("recusa nota, assunto e texto que faltam", () => {
    expect(erro({ nota: undefined })).toMatch(/nota de 1 a 5/);
    expect(erro({ nota: "6" })).toMatch(/nota de 1 a 5/);
    expect(erro({ assunto: "X" })).toBe("Escolha o assunto.");
    expect(erro({ texto: "ruim" })).toMatch(/mínimo 10/);
  });
  it("média com uma casa", () => {
    expect(mediaNotas([1, 2, 2])).toBe(1.7);
    expect(mediaNotas([])).toBeNull();
  });
});

describe("S29: reclamações no resumo mensal", () => {
  const r = (assunto: string, base: string | null, nota = 2, status = "NOVA") => ({ assunto, base, nota, status });
  it("ordena assuntos e bases do maior para o menor, com o motivo de cada base", () => {
    const x = resumoReclamacoes([r("SISTEMA", "B"), r("ATRASO", "A"), r("ATRASO", "A", 1, "RESOLVIDA"), r("FALTA", "A"), r("ATRASO", null)], 4);
    expect(x.assuntos).toEqual([{ assunto: "ATRASO", n: 3 }, { assunto: "FALTA", n: 1 }, { assunto: "SISTEMA", n: 1 }]);
    expect(x.maisReclamados).toEqual(["ATRASO"]);
    expect(x.bases).toEqual([{ base: "A", n: 3, motivos: ["ATRASO"] }, { base: "B", n: 1, motivos: ["SISTEMA"] }]);
    expect([x.total, x.totalAntes, x.media, x.resolvidas, x.semBase]).toEqual([5, 4, 1.8, 1, 1]);
  });
  it("empate mostra todos; mês vazio não quebra", () => {
    expect(resumoReclamacoes([r("SISTEMA", "B"), r("ATRASO", "B")], 0).maisReclamados).toEqual(["ATRASO", "SISTEMA"]);
    expect(resumoReclamacoes([], 0)).toMatchObject({ total: 0, media: null, maisReclamados: [], bases: [] });
  });
});

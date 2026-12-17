import { describe, expect, it } from "vitest";
import { mediaNotas, reclamacaoSchema } from "./rules";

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

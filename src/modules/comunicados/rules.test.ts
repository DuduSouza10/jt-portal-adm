import { describe, expect, it } from "vitest";
import { botaoDe, publicoDe } from "./rules";

describe("botaoDe (E35)", () => {
  it("reclamações levam ao questionário; o padrão abre o portal", () => {
    expect(botaoDe("reclamacoes", "https://x").url).toBe("https://x/reclamar");
    expect(botaoDe("inicio", "https://x")).toEqual({ url: "https://x", rotulo: "Abrir o Supply Dock" });
  });
});

describe("publicoDe", () => {
  const todos = { grupos: ["oc_1", "oc_2"], pessoas: ["ou_1"] };
  it("ambos mantém grupos e pessoas", () => expect(publicoDe(todos, "ambos")).toEqual(todos));
  it("grupos tira as pessoas", () => expect(publicoDe(todos, "grupos")).toEqual({ grupos: ["oc_1", "oc_2"], pessoas: [] }));
  it("pessoas tira os grupos", () => expect(publicoDe(todos, "pessoas")).toEqual({ grupos: [], pessoas: ["ou_1"] }));
});

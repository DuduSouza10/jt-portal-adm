import { describe, expect, it } from "vitest";
import { publicoDe } from "./rules";

describe("publicoDe", () => {
  const todos = { grupos: ["oc_1", "oc_2"], pessoas: ["ou_1"] };
  it("ambos mantém grupos e pessoas", () => expect(publicoDe(todos, "ambos")).toEqual(todos));
  it("grupos tira as pessoas", () => expect(publicoDe(todos, "grupos")).toEqual({ grupos: ["oc_1", "oc_2"], pessoas: [] }));
  it("pessoas tira os grupos", () => expect(publicoDe(todos, "pessoas")).toEqual({ grupos: [], pessoas: ["ou_1"] }));
});

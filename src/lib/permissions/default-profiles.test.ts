import { describe, expect, it } from "vitest";
import { isSubsetOf } from "@/modules/acessos/rules";
import { sanitizePermissions } from "./catalog";
import { DEFAULT_PROFILES } from "./default-profiles";

describe("tipos de acesso padrão", () => {
  it("só usam permissões que existem no catálogo", () => {
    for (const p of DEFAULT_PROFILES) expect(sanitizePermissions(p.permissions), p.key).toEqual(p.permissions);
  });

  it("chaves únicas", () => {
    const keys = DEFAULT_PROFILES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("o Administrador consegue conceder todos os perfis, menos Dev e Financeiro (F1)", () => {
    const admin = DEFAULT_PROFILES.find((p) => p.key === "admin")!;
    for (const p of DEFAULT_PROFILES.filter((x) => x.key !== "dev" && x.key !== "financeiro"))
      expect(isSubsetOf(p.permissions, admin.permissions), p.key).toBe(true);
  });

  it("E9: Base e Franquia só pedem insumos e acompanham os próprios pedidos", () => {
    // franquias.*: a Franquia usa a aba Franquias (pedidos, lacres, estoque e relatórios dela), decisão do Diogo 2026-11-24.
    const solicitante = ["produtos.precos", "solicitacoes.criar", "solicitacoes.ver", "franquias.ver", "franquias.estoque"];
    for (const key of ["base", "franquia"]) {
      const p = DEFAULT_PROFILES.find((x) => x.key === key)!;
      expect(p.scope, key).toBe("BASE");
      expect(p.permissions.filter((x) => !solicitante.includes(x)), key).toEqual([]);
      // Sem a aba Produtos: o catálogo tem itens que só a matriz tem (decisão do Diogo, 2026-11-22).
      expect(p.permissions, key).not.toContain("produtos.ver");
    }
  });

  it("E9: Expedição só acessa a expedição", () => {
    const p = DEFAULT_PROFILES.find((x) => x.key === "expedicao")!;
    expect(p.permissions).toEqual(["expedicao.enviar"]);
  });

  it("F1: o financeiro é só do perfil próprio (e do Dev)", () => {
    expect(DEFAULT_PROFILES.filter((p) => p.permissions.includes("financeiro.gerenciar")).map((p) => p.key)).toEqual(["financeiro"]);
    expect(DEFAULT_PROFILES.find((p) => p.key === "financeiro")!.permissions).toEqual(["financeiro.gerenciar"]);
  });
});

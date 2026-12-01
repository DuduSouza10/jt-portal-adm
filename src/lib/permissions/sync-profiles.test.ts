import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILES } from "./default-profiles";
import { sincronizarPerfisPadrao } from "./sync-profiles";

type Linha = { id: string; key: string; name: string; description: string | null; scope: string; permissions: string[]; system: boolean };

/** Banco falso em memória: só o que o sync usa de `accessProfile`. */
function bancoFalso(inicial: Linha[] = []) {
  const linhas = [...inicial];
  const db = {
    accessProfile: {
      findUnique: async ({ where }: { where: { key: string } }) => linhas.find((l) => l.key === where.key) ?? null,
      create: async ({ data }: { data: Omit<Linha, "id"> }) => void linhas.push({ id: `id-${data.key}`, ...data }),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Linha> }) =>
        void Object.assign(linhas.find((l) => l.id === where.id)!, data),
    },
  };
  return { db: db as unknown as Parameters<typeof sincronizarPerfisPadrao>[0], linhas };
}

describe("sincronizarPerfisPadrao (o deploy não desfaz o que o Dev marcou)", () => {
  it("banco novo: cria todos os tipos de acesso padrão", async () => {
    const { db, linhas } = bancoFalso();
    const criados = await sincronizarPerfisPadrao(db);
    expect(criados).toHaveLength(DEFAULT_PROFILES.length);
    expect(linhas.every((l) => l.system)).toBe(true);
  });

  it("tipo que já existe não é regravado: permissões, nome, descrição e alcance ficam como o Dev deixou", async () => {
    const sup = DEFAULT_PROFILES.find((p) => p.key === "supervisor")!;
    const editado: Linha = {
      id: "x1",
      key: "supervisor",
      name: "Supervisor (ajustado)",
      description: "texto do Dev",
      scope: "REGIONAL",
      permissions: [...sup.permissions, "relatorios.ver", "estoque.ver"],
      system: true,
    };
    const { db, linhas } = bancoFalso([editado]);
    const copia = structuredClone(editado);

    const criados = await sincronizarPerfisPadrao(db);

    expect(criados).not.toContain("supervisor");
    expect(linhas.find((l) => l.key === "supervisor")).toEqual(copia);
    // os que faltavam foram criados
    expect(linhas).toHaveLength(DEFAULT_PROFILES.length);
  });

  it("rodar duas vezes seguidas não muda nada (idempotente)", async () => {
    const { db, linhas } = bancoFalso();
    await sincronizarPerfisPadrao(db);
    const antes = structuredClone(linhas);
    expect(await sincronizarPerfisPadrao(db)).toEqual([]);
    expect(linhas).toEqual(antes);
  });

  it("o Dev sempre mantém controle total (*), para ninguém se trancar fora", async () => {
    const dev = DEFAULT_PROFILES.find((p) => p.key === "dev")!;
    const { db, linhas } = bancoFalso([
      { id: "d1", key: "dev", name: dev.name, description: dev.description ?? null, scope: dev.scope, permissions: ["usuarios.ver"], system: true },
    ]);
    await sincronizarPerfisPadrao(db);
    expect(linhas.find((l) => l.key === "dev")!.permissions).toEqual(["*"]);
  });
});

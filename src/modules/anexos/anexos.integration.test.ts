/** Fotos e áudios do chat (S25) contra um PostgreSQL real: tipo, uso único e limpeza depois de 7 dias. */
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { purgeAnexos, tipoDoMime, usarAnexo } from "./service";

const tag = `ax${Date.now().toString(36)}`;
const dono = { id: `${tag}-u` } as never;

afterAll(async () => {
  await db.anexo.deleteMany({ where: { donoId: { startsWith: tag } } });
  await db.$disconnect();
});

describe("anexos do chat", () => {
  it("aceita foto e áudio, recusa o resto", () => {
    expect(tipoDoMime("image/jpeg")).toBe("foto");
    expect(tipoDoMime("audio/webm;codecs=opus")).toBe("audio");
    expect(tipoDoMime("application/pdf")).toBeNull();
  });

  it("só o dono usa, e uma vez; some depois de 7 dias", async () => {
    const a = await db.anexo.create({ data: { donoId: `${tag}-u`, mime: "image/png", tamanho: 1, data: new Uint8Array([1]) } });
    await expect(db.$transaction((tx) => usarAnexo(tx, { id: "outro" } as never, a.id))).rejects.toThrow("Anexo não encontrado");
    expect(await db.$transaction((tx) => usarAnexo(tx, dono, a.id))).toEqual({ anexoId: a.id, anexoTipo: "foto" });

    const velho = await db.anexo.create({ data: { donoId: `${tag}-u`, mime: "audio/webm", tamanho: 1, data: new Uint8Array([1]), createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    await purgeAnexos();
    expect(await db.anexo.findUnique({ where: { id: velho.id } })).toBeNull();
    expect(await db.anexo.findUnique({ where: { id: a.id } })).not.toBeNull();
  });
});

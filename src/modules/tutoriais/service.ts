import "server-only";
import { cache } from "react";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions/check";
import { TUTORIAIS, type Videos } from "./rules";

const KEY = "tutoriais";

/** Vídeos cadastrados. Só entra o que tem formato de código do YouTube: o valor vai para o endereço do player. */
export const getVideos = cache(async (): Promise<Videos> => {
  const v = (await db.setting.findUnique({ where: { key: KEY } }))?.value;
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  return Object.fromEntries(TUTORIAIS.flatMap(({ key }) => (typeof o[key] === "string" && /^[A-Za-z0-9_-]{11}$/.test(o[key]) ? [[key, o[key]]] : [])));
});

/** Os que esta pessoa usa no trabalho dela e já têm vídeo. */
export async function videosPara(user: CurrentUser) {
  const v = await getVideos();
  return TUTORIAIS.filter((x) => v[x.key] && can(user, x.permission)).map((x) => ({ key: x.key, id: v[x.key]! }));
}

export async function salvarVideos(actor: CurrentUser, value: Videos) {
  await db.$transaction(async (tx) => {
    const antes = await tx.setting.findUnique({ where: { key: KEY } });
    await tx.setting.upsert({ where: { key: KEY }, update: { value, updatedById: actor.id }, create: { key: KEY, value, updatedById: actor.id } });
    await audit({ actorId: actor.id, action: "configuracao.tutoriais", entity: "Setting", entityId: KEY, summary: "Alterou os vídeos de ajuda", data: { de: (antes?.value ?? {}) as object, para: value } }, tx);
  });
}

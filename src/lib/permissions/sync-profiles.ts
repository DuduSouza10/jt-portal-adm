import type { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_PROFILES } from "./default-profiles";

/**
 * Tipos de acesso padrão no deploy (chamado pelo seed, que roda em todo deploy de produção).
 *
 * Só CRIA o que ainda não existe. Tipo de acesso que já existe nunca é regravado: nome, descrição, alcance e
 * permissões que o Dev ajustou em "Tipos de acesso" valem para sempre (pedido do Eduardo, 2026-12-01; antes cada
 * deploy devolvia tudo ao padrão do código). Mudar default-profiles.ts passa a valer só para banco novo; em produção
 * o Dev marca a permissão na tela. Única exceção: o Dev sempre mantém "*" (controle total), para ninguém se trancar fora.
 */
export async function sincronizarPerfisPadrao(db: Pick<PrismaClient, "accessProfile">) {
  const criados: string[] = [];
  for (const p of DEFAULT_PROFILES) {
    const existe = await db.accessProfile.findUnique({ where: { key: p.key }, select: { id: true, permissions: true } });
    if (!existe) {
      await db.accessProfile.create({ data: { ...p, system: true } });
      criados.push(p.key);
    } else if (p.key === "dev" && !existe.permissions.includes("*")) {
      await db.accessProfile.update({ where: { id: existe.id }, data: { permissions: ["*"] } });
    }
  }
  return criados;
}

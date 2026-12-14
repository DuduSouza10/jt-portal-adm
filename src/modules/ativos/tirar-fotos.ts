import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Tira as fotos do banco e devolve o endereço dos arquivos que sobraram sem dono. Dentro de uma transação, só passe a
 * lista para `apagarArquivos` DEPOIS que ela confirmar: arquivo apagado não volta.
 */
export async function tirarFotos(tx: Prisma.TransactionClient, where: { pendenciaId: { in: string[] } } | { ativoId: string } | { ativoId: null; pendenciaId: null; createdAt: { lt: Date } }) {
  const fotos = await tx.ativoFoto.findMany({ where, select: { id: true, caminho: true } });
  if (!fotos.length) return [];
  const ids = fotos.map((f) => f.id);
  await tx.ativoFoto.deleteMany({ where: { AND: [where, { id: { in: ids } }] } });
  // Alguém usou a foto entre a busca e a limpeza: a linha ficou, e o arquivo também fica.
  const ficaram = new Set((await tx.ativoFoto.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((f) => f.id));
  return fotos.flatMap((f) => (f.caminho && !ficaram.has(f.id) ? [f.caminho] : []));
}

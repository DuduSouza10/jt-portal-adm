import "server-only";
import { db } from "@/lib/db";
import { isBotEnabled } from "@/lib/feishu/config";
import { uploadImage } from "@/lib/feishu/send";
import { errorInfo, logger } from "@/lib/logger";
import { FOTO_ENVIO_DIAS, FOTO_SEPARACAO_DIAS } from "./rules";

/**
 * Apaga as fotos de envio com mais de FOTO_ENVIO_DIAS dias, para não encher o banco (X5). O pedido continua, sem a foto.
 * Roda no agendador e também a cada envio, para funcionar mesmo sem o agendador ligado.
 */
export async function purgeOldShipmentPhotos(now = new Date()) {
  const r = await db.shipmentPhoto.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - FOTO_ENVIO_DIAS * 86_400_000) } } });
  return { deleted: r.count };
}

/** S35: apaga as fotos de separação vencidas. Roda no agendador e a cada foto nova. */
export async function purgeOldFotosSeparacao(now = new Date()) {
  const r = await db.fotoSeparacao.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - FOTO_SEPARACAO_DIAS * 86_400_000) } } });
  return { deleted: r.count };
}

/** Sobe a foto para o Feishu, para o aviso de "enviada" já ir com ela. Se falhar, o envio segue e o aviso vai sem foto. */
export async function fotoNoFeishu(photo: { mime: string; data: Uint8Array }) {
  if (!isBotEnabled()) return null;
  try {
    return await uploadImage(photo.data, photo.mime, 8_000);
  } catch (e) {
    logger.warn("expedicao.foto_feishu_falhou", errorInfo(e));
    return null;
  }
}

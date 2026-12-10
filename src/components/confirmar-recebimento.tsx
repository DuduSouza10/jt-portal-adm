import { getCurrentUser } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { precisaConfirmarBase } from "@/modules/acessos/informar-base.service";
import { enviadosParaConfirmar } from "@/modules/solicitacoes/queries";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { ConfirmarRecebimentoDialog } from "./confirmar-recebimento-dialog";

const MAX_ITENS = 4;

/** S28: "Seu pedido chegou?" para quem é da base e tem pedido enviado sem confirmar. Espera a pergunta da base (E29). */
export async function ConfirmarRecebimento() {
  const user = await getCurrentUser();
  if (!user || user.suporte || user.mustChangePassword) return null;
  const pedidos = await enviadosParaConfirmar(user);
  if (!pedidos.length || (await precisaConfirmarBase(user))) return null;
  const t = await getT();
  return (
    <ConfirmarRecebimentoDialog
      pedidos={pedidos.map((p) => ({
        id: p.id,
        numero: formatNumber(p.number),
        base: p.base.code,
        enviadoEm: p.shippedAt ? fmtDateTime(p.shippedAt, t.locale) : "",
        fotoId: p.shipmentPhotoId,
        itens: p.itens.slice(0, MAX_ITENS).map((i) => `${i.produto.name}: ${i.separated} ${i.produto.unit}`),
        mais: Math.max(0, p.itens.length - MAX_ITENS),
      }))}
    />
  );
}

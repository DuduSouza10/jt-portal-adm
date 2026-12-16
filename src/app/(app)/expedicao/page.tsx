import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { getT } from "@/i18n/server";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { filaExpedicao } from "@/modules/solicitacoes/queries";
import { PageHeader } from "@/components/page-header";
import { ShippingBoard, type ReadyOrder, type ShippedOrder } from "./shipping-board";
import { TutorialBotao } from "@/components/tutorial-botao";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.expedicao.label") };
}

/** Expedição (vinda do sistema antigo): só precisa de expedicao.enviar (perfil Expedição, regra E9). */
export default async function ExpedicaoPage(props: PageProps<"/expedicao">) {
  const { pedido, regional, q } = await props.searchParams;
  // Escaneou o QR do papel de envio sem ser da expedição (ex.: a base): abre o pedido.
  const quem = await requireUser();
  if (typeof pedido === "string" && /^[A-Za-z0-9_-]{10,40}$/.test(pedido) && !can(quem, "expedicao.enviar")) redirect(`/solicitacoes/${pedido}`);
  const user = await requirePermission("expedicao.enviar");
  const t = await getT();
  const { ready, shipped } = await filaExpedicao(user);

  const readyRows: ReadyOrder[] = ready.map((o) => ({
    id: o.id,
    number: formatNumber(o.number),
    priority: o.priority,
    partial: o.partial,
    separatedAt: o.separatedAt?.toISOString() ?? null,
    baseCode: o.base.code,
    baseName: o.base.name,
    baseCity: o.base.city,
    regional: o.base.regional.code,
    items: o._count.itens,
    ativos: o._count.ativos,
  }));
  const shippedRows: ShippedOrder[] = shipped.map((o) => ({
    id: o.id,
    number: formatNumber(o.number),
    shippedAt: o.shippedAt!.toISOString(),
    tripId: o.tripId,
    volumes: o.volumes,
    baseCode: o.base.code,
  }));

  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.expedicao.label")} description={t("solicitacoes.expedicao.descricao")} actions={<TutorialBotao assunto="expedicao" />} />
      <div className="max-w-4xl">
        <ShippingBoard ready={readyRows} shipped={shippedRows} preselect={typeof pedido === "string" ? pedido : undefined}
          regionalInicial={typeof regional === "string" ? regional : ""}
          buscaInicial={typeof q === "string" ? q : ""}
        />
      </div>
    </div>
  );
}

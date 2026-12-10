import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { FiltroForm } from "@/components/filtro-form";
import { FotoEnvio } from "@/components/foto-envio";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Pagination, pageParam, param } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { fotosDosEnvios } from "@/modules/solicitacoes/queries";
import { FOTO_ENVIO_DIAS, formatNumber } from "@/modules/solicitacoes/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.fotosEnvios.label") };
}

const PAGE_SIZE = 24;

/** S27: fotos que a expedição tira ao confirmar o envio. Só quem aprova pedidos (Admin e Dev). */
export default async function FotosEnviosPage(props: PageProps<"/admin/fotos-envios">) {
  const user = await requirePermission("solicitacoes.aprovar");
  const t = await getT();
  const sp = await props.searchParams;
  const q = param(sp, "q")?.trim() ?? "";
  const regional = param(sp, "regional") ?? "";
  const s = param(sp, "situacao");
  const situacao = s === "aguardando" || s === "recebido" ? s : undefined;
  const page = pageParam(sp);
  const [{ fotos, total, aguardando, recebidos }, regionais] = await Promise.all([
    fotosDosEnvios(user, { q: q || undefined, regionalId: regional || undefined, situacao, page, pageSize: PAGE_SIZE }),
    db.regional.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.fotosEnvios.label")} description={t("fotosEnvios.descricao")} />
      <FiltroForm className="flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder={t("fotosEnvios.buscar")} className="max-w-sm" />
        <SelectBox name="regional" defaultValue={regional} className="max-w-64">
          <option value="">{t("usuarios.todasRegionais")}</option>
          {regionais.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} · {r.name}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="situacao" defaultValue={situacao ?? ""} className="max-w-64">
          <option value="">{t("fotosEnvios.todos")}</option>
          <option value="aguardando">{t("fotosEnvios.aguardando")}</option>
          <option value="recebido">{t("fotosEnvios.recebido")}</option>
        </SelectBox>
      </FiltroForm>
      <p className="text-sm">
        <span className="font-medium text-success">{t("fotosEnvios.nRecebidos", { n: recebidos })}</span>
        <span className="text-muted-foreground"> · {t("fotosEnvios.nAguardando", { n: aguardando })}</span>
      </p>
      {fotos.length === 0 ? (
        <EmptyState>{t(q || regional || situacao ? "fotosEnvios.vazioFiltro" : "fotosEnvios.vazio")}</EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {fotos.map((f) => {
            const primeiro = f.solicitacoes[0];
            const numeros = f.solicitacoes.map((s) => formatNumber(s.number)).join(", ");
            const quem = primeiro?.eventos.find((e) => e.toStatus === "ENVIADA")?.actor?.name;
            return (
              <Card key={f.id} className="gap-0 overflow-hidden py-0">
                <FotoEnvio id={f.id} alt={t("fotosEnvios.alt", { pedidos: numeros })} arquivo={`envio-${numeros.replace(/, /g, "_").slice(0, 80)}.jpg`} />
                <div className="space-y-2 p-3 text-sm">
                  <ul className="space-y-1">
                    {f.solicitacoes.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={`/solicitacoes/${s.id}`} className="font-mono font-semibold underline-offset-2 hover:underline">
                          {formatNumber(s.number)}
                        </Link>
                        <span className="font-medium">{s.base.code}</span>
                        {s.volumes && <span className="text-xs text-muted-foreground">{t("fotosEnvios.volumes", { n: s.volumes })}</span>}
                        <Badge variant={s.receivedAt ? "secondary" : "outline"} className={s.receivedAt ? "text-success" : undefined}>
                          {t(s.receivedAt ? "fotosEnvios.recebido" : "fotosEnvios.aguardando")}
                        </Badge>
                        {s.receivedAt && (
                          <span className="w-full text-xs text-muted-foreground">
                            {t("fotosEnvios.confirmadoPor", { nome: s.eventos.find((e) => e.toStatus === "RECEBIDA")?.actor?.name ?? "—", data: fmtDateTime(s.receivedAt, t.locale) })}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="text-xs text-muted-foreground">
                    <p>{fmtDateTime(f.createdAt, t.locale)}</p>
                    {quem && <p>{t("fotosEnvios.por", { nome: quem })}</p>}
                    {primeiro?.tripId && <p className="break-all">{t("fotosEnvios.viagem", { id: primeiro.tripId })}</p>}
                    {primeiro?.shippingNotes && <p className="whitespace-pre-wrap">{primeiro.shippingNotes}</p>}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} basePath="/admin/fotos-envios" params={{ q, regional, situacao }} />
      <p className="text-xs text-muted-foreground">{t("fotosEnvios.prazo", { n: FOTO_ENVIO_DIAS })}</p>
    </div>
  );
}

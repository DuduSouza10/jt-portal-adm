import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { EmptyState, PageHeader } from "@/components/page-header";
import { param } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SelectBox } from "@/components/ui/combobox";
import { listarReclamacoes } from "@/modules/reclamacoes/service";
import { ASSUNTOS, RECLAMACAO_STATUS, type Assunto, type ReclamacaoStatus } from "@/modules/reclamacoes/rules";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { ResponderForm } from "./responder-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.reclamacoesRecebidas.label") };
}

/** E35: tudo o que reclamaram, com quem, onde, a nota e a resposta da equipe. */
export default async function ReclamacoesRecebidasPage(props: PageProps<"/admin/reclamacoes">) {
  const user = await requirePermission("duvidas.responder");
  const [t, sp] = await Promise.all([getT(), props.searchParams]);
  const status = RECLAMACAO_STATUS.find((s) => s === param(sp, "status"));
  const assunto = ASSUNTOS.find((a) => a === param(sp, "assunto"));
  const regionais = await db.regional.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  const regionalId = regionais.find((r) => r.id === param(sp, "regional"))?.id;
  const r = await listarReclamacoes(user, { status, assunto, regionalId });
  const numeros: [string, string | number][] = [
    [t("reclamacoes.total"), r.total],
    [t("reclamacoes.novas"), r.porStatus("NOVA")],
    [t("reclamacoes.resolvidas"), r.porStatus("RESOLVIDA")],
    [t("reclamacoes.media"), r.media === null ? "—" : `${r.media.toLocaleString(t.locale)} / 5`],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.reclamacoesRecebidas.label")} description={t("nav.reclamacoesRecebidas.description")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {numeros.map(([rotulo, valor]) => (
          <Card key={rotulo}>
            <CardContent>
              <p className="text-xs text-muted-foreground">{rotulo}</p>
              <p className="text-2xl font-semibold tabular-nums">{valor}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {r.assuntos.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("reclamacoes.maisFalados")}: {r.assuntos.map((a) => `${t(`reclamacoes.a_${a.assunto}`)} (${a.n})`).join(" · ")}
        </p>
      )}
      <form className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <SelectBox name="regional" defaultValue={regionalId ?? ""} aria-label={t("comunicados.regional")}>
          <option value="">{t("comunicados.todas")}</option>
          {regionais.map((x) => (
            <option key={x.id} value={x.id}>
              {x.code} · {x.name}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="assunto" defaultValue={assunto ?? ""} aria-label={t("reclamacoes.assunto")}>
          <option value="">{t("reclamacoes.todosAssuntos")}</option>
          {ASSUNTOS.map((a) => (
            <option key={a} value={a}>
              {t(`reclamacoes.a_${a}`)}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="status" defaultValue={status ?? ""} aria-label={t("reclamacoes.situacao")}>
          <option value="">{t("reclamacoes.todasSituacoes")}</option>
          {RECLAMACAO_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`reclamacoes.st_${s}`)}
            </option>
          ))}
        </SelectBox>
        <Button type="submit" variant="outline">
          {t("reclamacoes.filtrar")}
        </Button>
      </form>
      {r.lista.length === 0 && <EmptyState>{t("reclamacoes.vazio")}</EmptyState>}
      {r.lista.length === 200 && <p className="text-xs text-muted-foreground">{t("reclamacoes.limite")}</p>}
      {r.lista.map((x) => (
        <Card key={x.id}>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{x.autor.name}</span>
              <span className="text-sm text-muted-foreground">{x.base ? `${x.base.regional.code} · ${x.base.code} · ${x.base.name}` : t("reclamacoes.semBase")}</span>
              <Badge variant={x.status === "NOVA" ? "default" : x.status === "RESOLVIDA" ? "secondary" : "outline"}>{t(`reclamacoes.st_${x.status as ReclamacaoStatus}`)}</Badge>
            </div>
            <p className="flex flex-wrap gap-x-3 text-sm">
              <span className={x.nota <= 2 ? "font-medium text-destructive" : "font-medium"}>{t("reclamacoes.notaN", { n: x.nota })}</span>
              <span>{t(`reclamacoes.a_${x.assunto as Assunto}`)}</span>
              {x.pedidoNumero &&
                (x.pedidoId ? (
                  <Link href={`/solicitacoes/${x.pedidoId}`} className="text-primary underline">
                    {formatNumber(x.pedidoNumero)}
                  </Link>
                ) : (
                  <span>{formatNumber(x.pedidoNumero)}</span>
                ))}
              <span className="text-muted-foreground">{fmtDateTime(x.createdAt, t.locale)}</span>
            </p>
            <p className="text-sm break-words whitespace-pre-wrap">{x.texto}</p>
            {x.sugestao && (
              <div className="rounded-lg bg-muted p-3 text-sm">
                <p className="text-xs text-muted-foreground">{t("reclamacoes.sugestaoTitulo")}</p>
                <p className="break-words whitespace-pre-wrap">{x.sugestao}</p>
              </div>
            )}
            <details>
              <summary className="cursor-pointer text-sm text-primary underline">
                {x.resposta ? t("reclamacoes.verResposta", { nome: x.respondidaPor ?? "" }) : t("reclamacoes.responder")}
              </summary>
              <div className="pt-3">
                <ResponderForm id={x.id} status={x.status} resposta={x.resposta} />
              </div>
            </details>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

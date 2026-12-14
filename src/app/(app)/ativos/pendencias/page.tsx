import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { getT } from "@/i18n/server";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MOTIVOS } from "@/modules/ativos/importacao-rules";
import { listarPendencias } from "@/modules/ativos/queries";
import { DescartarButton } from "./descartar-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ativos.pendencias.titulo") };
}

/** A7: o que veio na planilha sem plaqueta certa, por base. Colou a etiqueta: "Cadastrar" já leva os dados e as fotos. */
export default async function PendenciasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission("ativos.operar");
  const t = await getT();
  const sp = await searchParams;
  const regionalSel = typeof sp.regional === "string" ? sp.regional : "";
  const baseSel = typeof sp.base === "string" ? sp.base : "";
  const [todos, regionais] = await Promise.all([
    listarPendencias(user),
    db.regional.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  // 1) Filtro de regional (sempre à mostra). 2) Uma aba por base, com a contagem. 3) A lista só da base escolhida.
  const daRegional = regionalSel ? todos.filter((i) => i.base.regional.id === regionalSel) : todos;
  const bases = [...new Map(daRegional.map((i) => [i.base.id, i.base])).values()];
  const b = bases.find((x) => x.id === baseSel);
  const link = (r: string, base = "") => `/ativos/pendencias?${new URLSearchParams({ ...(r && { regional: r }), ...(base && { base }) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title={t("ativos.pendencias.titulo")} description={t("ativos.pendencias.descricao", { n: daRegional.length })} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      <nav className="flex flex-wrap gap-2" aria-label={t("ativos.pendencias.porRegional")}>
        <Button asChild size="sm" variant={regionalSel ? "outline" : "default"}>
          <Link href="/ativos/pendencias">{t("ativos.pendencias.todas", { n: todos.length })}</Link>
        </Button>
        {regionais.map((r) => (
          <Button key={r.id} asChild size="sm" variant={regionalSel === r.id ? "default" : "outline"}>
            <Link href={link(r.id)}>
              {r.code} · {r.name} ({todos.filter((i) => i.base.regional.id === r.id).length})
            </Link>
          </Button>
        ))}
      </nav>
      {bases.length === 0 ? (
        <EmptyState>{t("ativos.pendencias.vazio")}</EmptyState>
      ) : (
        <Card>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("ativos.pendencias.escolhaBase")}</p>
            <div className="flex flex-wrap gap-2">
              {bases.map((x) => (
                <Link
                  key={x.id}
                  href={link(regionalSel, x.id === baseSel ? "" : x.id)}
                  aria-current={x.id === baseSel ? "page" : undefined}
                  className={cn("rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted", x.id === baseSel && "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}
                >
                  {x.code} <span className="opacity-70">({daRegional.filter((i) => i.base.id === x.id).length})</span>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      {b && (() => {
        const daBase = daRegional.filter((i) => i.base.id === b.id);
        return (
          <Card>
            <CardHeader className="flex flex-wrap items-center gap-3">
              <CardTitle>
                {b.code} · {b.name} <span className="text-sm font-normal text-muted-foreground">({daBase.length})</span>
              </CardTitle>
              {/* A7: planilha para mandar à base colocar as etiquetas que faltam. */}
              <Button asChild size="sm" variant="outline" className="ml-auto">
                <a href={`/api/ativos/pendencias/planilha?base=${b.id}`} download>
                  <Download /> {t("ativos.pendencias.baixar")}
                </a>
              </Button>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {daBase.map((i) => {
                  const motivo = MOTIVOS.find((m) => m === i.motivo);
                  return (
                    <li key={i.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                      {i.fotos.slice(0, 2).map((f) => (
                        <a key={f.id} href={`/api/ativos/fotos/${f.id}`} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/ativos/fotos/${f.id}`} alt={t("ativos.separar.fotoDe", { tipo: i.nome })} className="size-16 rounded-md border object-cover" loading="lazy" />
                        </a>
                      ))}
                      <div className="min-w-48 flex-1">
                        <p className="font-medium">{i.nome}</p>
                        <p className="text-warning">
                          {motivo && t(`ativos.motivo.${motivo}`)}
                          {i.lida && i.motivo !== "SEM_PLAQUETA" && ` (${i.lida})`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[i.local, i.estado && t(`ativos.estado.${i.estado}`), i.observacao, `${i.arquivo}, ${t("ativos.importar.linha", { n: i.linha })}`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <Button asChild size="sm">
                        <Link href={`/ativos/novo?pendencia=${i.id}`}>{t("ativos.pendencias.cadastrar")}</Link>
                      </Button>
                      <DescartarButton id={i.id} nome={i.nome} />
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        );
      })()}
    </div>
  );
}

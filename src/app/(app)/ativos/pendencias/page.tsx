import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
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
  const filtro = typeof sp.regional === "string" ? sp.regional : "";
  const todos = await listarPendencias(user);
  // Separado por regional (MG, SPN...): abas no topo e um bloco por regional.
  const regionais = [...new Map(todos.map((i) => [i.base.regional.id, i.base.regional])).values()].sort((a, b) => a.code.localeCompare(b.code));
  const itens = filtro ? todos.filter((i) => i.base.regional.id === filtro) : todos;
  const bases = [...new Map(itens.map((i) => [i.base.id, i.base])).values()];
  return (
    <div className="space-y-4">
      <PageHeader title={t("ativos.pendencias.titulo")} description={t("ativos.pendencias.descricao", { n: itens.length })} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      {regionais.length > 1 && (
        <nav className="flex flex-wrap gap-2" aria-label={t("ativos.pendencias.porRegional")}>
          <Button asChild size="sm" variant={filtro ? "outline" : "default"}>
            <Link href="/ativos/pendencias">{t("ativos.pendencias.todas", { n: todos.length })}</Link>
          </Button>
          {regionais.map((r) => (
            <Button key={r.id} asChild size="sm" variant={filtro === r.id ? "default" : "outline"}>
              <Link href={`/ativos/pendencias?regional=${r.id}`}>
                {r.code} · {r.name} ({todos.filter((i) => i.base.regional.id === r.id).length})
              </Link>
            </Button>
          ))}
        </nav>
      )}
      {bases.length === 0 && <EmptyState>{t("ativos.pendencias.vazio")}</EmptyState>}
      {bases.map((b, k) => {
        const novaRegional = k === 0 || bases[k - 1].regional.id !== b.regional.id;
        const daBase = itens.filter((i) => i.base.id === b.id);
        return (
          <div key={b.id} className="space-y-4">
          {novaRegional && (
            <h2 className="pt-2 text-lg font-semibold">
              {b.regional.code} · {b.regional.name}{" "}
              <span className="text-sm font-normal text-muted-foreground">({itens.filter((i) => i.base.regional.id === b.regional.id).length})</span>
            </h2>
          )}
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
          </div>
        );
      })}
    </div>
  );
}

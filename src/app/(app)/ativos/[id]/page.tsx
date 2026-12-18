import type { Metadata } from "next";
import type { FotoCadastro } from "@/modules/ativos/rules";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { FotoEnvio } from "@/components/foto-envio";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAtivo, numerosDosPedidos } from "@/modules/ativos/queries";
import { SO_CADASTRO } from "@/modules/ativos/service";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { ApagarAtivo } from "./apagar-ativo";
import { EditarAtivo } from "./editar-ativo";
import { MudancaFeishu } from "../mudanca-feishu";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ativos.ficha.titulo") };
}

/** Ficha do ativo. Base, responsável e status mudam pelos pedidos, nunca aqui; os outros dados dá para editar (A9). Cadastro errado pode ser apagado (A8). */
export default async function AtivoPage(props: PageProps<"/ativos/[id]">) {
  const user = await requirePermission("ativos.ver");
  const t = await getT();
  const { id } = await props.params;
  const a = await getAtivo(user, id);
  if (!a) notFound();
  const pedidos = await numerosDosPedidos(a.movimentacoes.map((m) => m.solicitacaoId));
  const soCadastro = a.movimentacoes.every((m) => (SO_CADASTRO as readonly string[]).includes(m.tipo));
  const campos = [
    ["base", `${a.base.code} · ${a.base.name}`],
    ["centroCusto", a.base.centroCusto],
    ["responsavel", a.responsavel?.name],
    ["estado", t(`ativos.estado.${a.estado}`)],
    ["local", a.local],
    ["marca", a.marca],
    ["modelo", a.modelo],
    ["serie", a.serie],
    ["imei", a.imei],
    ["notaFiscal", a.notaFiscal],
    ["observacao", a.observacao],
  ] as const;
  const ficha = (
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {campos.map(([c, v]) => (
        <div key={c}>
          <dt className="text-xs text-muted-foreground">{t(`ativos.campo.${c}`)}</dt>
          <dd className="font-medium">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div className="space-y-4">
      <PageHeader title={a.plaqueta} description={a.tipo.nome} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      <Badge variant="outline">{t(`ativos.status.${a.status}`)}</Badge>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Card>
            <CardContent>
              {can(user, "ativos.operar") ? (
                <EditarAtivo id={a.id} dados={{ estado: a.estado, local: a.local, marca: a.marca, modelo: a.modelo, serie: a.serie, imei: a.imei, notaFiscal: a.notaFiscal, observacao: a.observacao }}>
                  {ficha}
                </EditarAtivo>
              ) : (
                ficha
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("ativos.ficha.historico")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3 text-sm">
                {a.movimentacoes.map((m) => {
                  const n = m.solicitacaoId ? pedidos.get(m.solicitacaoId) : undefined;
                  return (
                    <li key={m.id} className="border-l-2 pl-3">
                      <p>
                        <span className="font-medium">{t(`ativos.mov.${m.tipo}`)}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {m.actorNome} · {fmtDateTime(m.createdAt, t.locale)}
                        </span>
                        {n && (
                          <Link href={`/solicitacoes/${m.solicitacaoId}`} className="ml-2 font-mono text-xs underline underline-offset-2">
                            {formatNumber(n)}
                          </Link>
                        )}
                      </p>
                      {m.baseAntes && m.baseAntes !== m.baseDepois && <Mudou rotulo={t("ativos.campo.base")} de={m.baseAntes} para={m.baseDepois} />}
                      {m.tipo !== "CADASTRO" && m.responsavelAntes !== m.responsavelDepois && <Mudou rotulo={t("ativos.campo.responsavel")} de={m.responsavelAntes ?? "—"} para={m.responsavelDepois ?? "—"} />}
                      {m.nota && <p className="text-xs text-muted-foreground">{m.nota}</p>}
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("ativos.ficha.fotos")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {a.fotos.length === 0 && <p className="text-sm text-muted-foreground">{t("ativos.ficha.semFotos")}</p>}
              {a.fotos.map((f) => (
                <div key={f.id} className="overflow-hidden rounded-md border">
                  {f.tipo && <p className="border-b px-2 py-1 text-xs font-medium">{t(`ativos.novo.foto_${f.tipo as FotoCadastro}`)}</p>}
                  <FotoEnvio rota="/api/ativos/fotos" id={f.id} alt={`${a.plaqueta} ${fmtDateTime(f.createdAt, t.locale)}`} arquivo={`${a.plaqueta}.jpg`} />
                </div>
              ))}
            </CardContent>
          </Card>
          {a.syncs.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("ativos.sync.titulo")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("ativos.sync.simulacao")}</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {a.syncs.map((s) => (
                  <div key={s.id} className="rounded-md border p-3">
                    <p className="pb-1 text-xs text-muted-foreground">{fmtDateTime(s.createdAt, t.locale)}</p>
                    <MudancaFeishu campos={s.campos} pendencias={s.pendencias} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {can(user, "ativos.excluir") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("ativos.apagar.titulo")}</CardTitle>
                <CardDescription>{t(soCadastro ? "ativos.apagar.descricao" : "ativos.apagar.naoPode")}</CardDescription>
              </CardHeader>
              {soCadastro && (
                <CardContent>
                  <ApagarAtivo ativo={{ id: a.id, plaqueta: a.plaqueta, tipo: a.tipo.nome }} />
                </CardContent>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Mudou({ rotulo, de, para }: { rotulo: string; de: string; para: string }) {
  return (
    <p className="flex flex-wrap items-center gap-1">
      <span className="text-muted-foreground">{rotulo}:</span> {de} <ArrowRight className="size-3.5" aria-hidden /> <span className="font-medium">{para}</span>
    </p>
  );
}

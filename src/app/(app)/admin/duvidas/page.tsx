import type { Metadata } from "next";
import { ChatAnexo, ChatComposer } from "@/components/chat-composer";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { conversa, conversas } from "@/modules/duvidas/service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AtivarAvisos } from "@/components/duvidas-avisos";
import { EmptyState, PageHeader } from "@/components/page-header";
import { param } from "@/components/pagination";
import { TextoComLinks } from "@/components/texto-com-links";
import { Archive, ArchiveRestore, Check, CheckCheck } from "lucide-react";
import { ApagarMensagem } from "@/components/duvidas-apagar";
import { Button } from "@/components/ui/button";
import { arquivarDuvidaAction, editarDuvidaAction, responderDuvidaAction } from "./actions";
import { MensagemEditavel } from "@/components/mensagem-editavel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("duvidas.tela.titulo") };
}

/** Administração → Dúvidas (E15): conversas do balão de ajuda; a equipe responde aqui. */
export default async function DuvidasPage(props: PageProps<"/admin/duvidas">) {
  const user = await requirePermission("duvidas.responder");
  const t = await getT();
  const sp = await props.searchParams;
  const todas = await conversas();
  // E27: abas Conversas / Arquivadas.
  const verArquivadas = param(sp, "arq") === "1";
  const lista = todas.filter((c) => c.arquivada === verArquivadas);
  const nArquivadas = todas.filter((c) => c.arquivada).length;
  const u = param(sp, "u") ?? lista[0]?.solicitanteId;
  const atual = todas.find((c) => c.solicitanteId === u);
  const qs = (id?: string) => { const q = new URLSearchParams(); if (verArquivadas) q.set("arq", "1"); if (id) q.set("u", id); return q.size ? `/admin/duvidas?${q}` : "/admin/duvidas"; };
  const [msgs, pessoa] = u
    ? await Promise.all([conversa(u), db.user.findUnique({ where: { id: u }, select: { id: true, name: true, login: true, duvidasVistoEm: true, bases: { select: { base: { select: { code: true } } } } } })])
    : [[], null];

  return (
    <>
      <PageHeader title={t("duvidas.tela.titulo")} description={t("duvidas.tela.descricao")} actions={<AtivarAvisos />} />
      <div className="flex gap-2">
        <Button asChild size="sm" variant={verArquivadas ? "outline" : "default"}>
          <Link href="/admin/duvidas">{t("duvidas.tela.abaConversas")}</Link>
        </Button>
        <Button asChild size="sm" variant={verArquivadas ? "default" : "outline"}>
          <Link href="/admin/duvidas?arq=1">
            <Archive /> {t("duvidas.tela.abaArquivadas")} ({nArquivadas})
          </Link>
        </Button>
      </div>
      {lista.length === 0 && !atual ? (
        <EmptyState>{t("duvidas.tela.vazio")}</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="py-0">
            <ul className="divide-y">
              {lista.map((c) => (
                <li key={c.solicitanteId}>
                  <Link href={qs(c.solicitanteId)} className={cn("block px-4 py-3 hover:bg-muted/50", c.solicitanteId === u && "bg-muted")}>
                    <p className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.solicitante.name}</span>
                      <span className={cn("shrink-0 text-xs", c.pendente ? "font-medium text-primary" : "text-muted-foreground")}>
                        {c.pendente ? t("duvidas.tela.pendente") : t("duvidas.tela.respondida")}
                      </span>
                    </p>
                    <p className="truncate text-sm text-muted-foreground">{c.texto || "—"}</p>
                    <p className="text-xs text-muted-foreground">{fmtDateTime(c.createdAt, t.locale)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          {pessoa ? (
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <CardTitle>
                  {pessoa.name}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    {pessoa.login}
                    {pessoa.bases.length > 0 && ` · ${pessoa.bases.map((b) => b.base.code).join(", ")}`}
                  </span>
                </CardTitle>
                {atual && (
                  <form action={arquivarDuvidaAction.bind(null, pessoa.id, !atual.arquivada)}>
                    <Button type="submit" size="sm" variant="outline">
                      {atual.arquivada ? <ArchiveRestore /> : <Archive />} {atual.arquivada ? t("duvidas.tela.desarquivar") : t("duvidas.tela.arquivar")}
                    </Button>
                  </form>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  {msgs.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                        m.bot ? "ml-auto border border-dashed bg-background" : m.daEquipe ? "ml-auto bg-primary text-primary-foreground" : "bg-muted",
                      )}
                    >
                      <p className="flex items-center gap-2 text-[11px] font-medium opacity-75">
                        <span className="flex-1">
                        {m.bot
                          ? `${t("duvidas.assistente")}${m.bot === "chamou" ? ` · ${t("duvidas.chamouEquipe")}` : ""}`
                          : m.daEquipe
                            ? `${t("duvidas.equipe")} · ${m.autor?.name ?? ""}`
                            : pessoa.name}{" "}
                        · {fmtDateTime(m.createdAt, t.locale)}
                        </span>
                        {!m.apagadaEm && <ApagarMensagem id={m.id} />}
                      </p>
                      {m.apagadaEm ? (
                        <p className="italic opacity-75">{t("chat.msgApagada")}</p>
                      ) : (
                        <>
                          {m.bot ? (
                            m.texto && <p className="whitespace-pre-wrap"><TextoComLinks texto={m.texto} /></p>
                          ) : (
                            <MensagemEditavel id={m.id} texto={m.texto} editada={!!m.editadaEm} podeEditar={m.autorId === user.id && !user.suporte} acao={editarDuvidaAction} />
                          )}
                          <ChatAnexo id={m.anexoId} tipo={m.anexoTipo} apagado={t("chat.apagado")} />
                        </>
                      )}
                      {/* Visto: só a equipe vê se a pessoa já abriu a conversa depois desta resposta. */}
                      {m.daEquipe && !m.apagadaEm && (
                        <p className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">
                          {pessoa.duvidasVistoEm && pessoa.duvidasVistoEm >= m.createdAt ? (
                            <><CheckCheck className="size-3.5" /> {t("chat.visto")}</>
                          ) : (
                            <><Check className="size-3.5" /> {t("chat.enviado")}</>
                          )}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
                <ChatComposer action={responderDuvidaAction.bind(null, pessoa.id)} name="texto" placeholder={t("duvidas.tela.respostaPh")} />
              </CardContent>
            </Card>
          ) : (
            <EmptyState>{t("duvidas.tela.escolha")}</EmptyState>
          )}
        </div>
      )}
    </>
  );
}

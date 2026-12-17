import type { Metadata } from "next";
import { can, canAccessBase } from "@/lib/permissions/check";
import { ChatAnexo, ChatComposer } from "@/components/chat-composer";
import { ApagarMensagem } from "@/components/duvidas-apagar";
import { MensagemEditavel } from "@/components/mensagem-editavel";
import { FotoEnvio } from "@/components/foto-envio";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Laptop, Printer, Truck, TriangleAlert } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { prioridadeText, statusText } from "@/i18n/labels";
import { ETAPAS, etapasParaVoltar, FOTO_ENVIO_DIAS, FOTO_SEPARACAO_DIAS, FOTOS_SEPARACAO, formatNumber, lacreDaFranquia, transitionError, type Acao, type OutroItem } from "@/modules/solicitacoes/rules";
import { almoxarifadosAtivos, comEstoqueIlimitado, disponivelPorAlmox, disponivelPorRegional, getSolicitacao, pedidosAnteriores, produtosParaPedir } from "@/modules/solicitacoes/queries";
import { opcoesCadastroAtivo } from "@/modules/ativos/queries";
import { getPedidoSettings } from "@/lib/settings";
import { allowed, canSee, podeEditarItens } from "@/modules/solicitacoes/service";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/page-header";
import { PriorityBadge, StatusBadge } from "../badges";
import { FotoSeparacao } from "./foto-separacao";
import { IrParaMensagens } from "./ir-para-mensagens";
import { UltimoPedido } from "./ultimo-pedido";
import {
  apagarComentarioAction,
  editarComentarioAction,
  aprovarAction,
  cancelarAction,
  adicionarItemAction,
  cancelarItemAction,
  excluirItemAction,
  editarQuantidadeAction,
  comentarAction,
  liberarNovoPedidoAction,
  iniciarSeparacaoAction,
  receberAction,
  recusarAction,
  separarAction,
  voltarEtapaAction,
  transferirAction,
} from "../actions";
import { AdicionarItemForm, BotaoForm, CancelarItemForm, EditarQuantidadeForm, ExcluirItemForm, QuantidadesForm, TextoForm, TransferirForm, VoltarEtapaForm } from "./forms";
import { db } from "@/lib/db";
import { mensagemVaiParaExpedicao } from "@/modules/solicitacoes/notify";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("solicitacoes.um") };
}

export default async function SolicitacaoPage(props: PageProps<"/solicitacoes/[id]">) {
  const user = await requireUser();
  const t = await getT();
  const { id } = await props.params;
  const sp = await props.searchParams;
  const s = await getSolicitacao(id);
  if (!s || !canSee(user, s)) notFound();

  const number = formatNumber(s.number);
  const pode = (a: Acao) => allowed(user, a, s) && !transitionError(a, s.status, number);
  // Itens digitados que não estão no cadastro (texto livre).
  const outros = Array.isArray(s.outrosItens) ? (s.outrosItens as OutroItem[]) : [];
  const itensAprovados = s.itens.filter((i) => (i.approved ?? 0) > 0);
  // S17: itens cancelados ficam à mostra (riscados, com o motivo) mas não entram na aprovação.
  const itensValem = s.itens.filter((i) => !i.cancelledAt);
  const ativosValem = s.ativos.filter((a) => !a.cancelledAt);
  const valem = itensValem.length + ativosValem.length + outros.filter((o) => !o.cancelado).length;
  const podeTirarItem = pode("aprovar") && valem > 1;
  // S21: quem aprova muda a quantidade pedida enquanto o pedido aguarda aprovação.
  const podeEditarQtd = pode("aprovar");
  // S33: quem fez o pedido adiciona e exclui itens só enquanto ele aguarda aprovação. Se também aprova, já tem "Cancelar item".
  const souSolicitante = podeEditarItens(user, s);
  const solicitanteEdita = souSolicitante && s.status === "PENDENTE";
  const podeExcluirMeu = solicitanteEdita && !pode("aprovar") && valem > 1;
  const itensTravados = souSolicitante && ["APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"].includes(s.status);
  const opcoesAdicionar = solicitanteEdita ? await opcoesParaAdicionar(s.base, new Set(itensValem.map((i) => i.produtoId))) : [];

  const [almoxarifados, disponivel] = pode("aprovar")
    ? await Promise.all([almoxarifadosAtivos(), disponivelPorAlmox(s.itens.filter((i) => !i.cancelledAt).map((i) => i.produtoId))])
    : [[], {}];
  // Almoxarifado da mesma regional da base vem primeiro e já escolhido.
  const almoxOrdenados = [...almoxarifados].sort((a, b) => Number(b.regionalId === s.base.regionalId) - Number(a.regionalId === s.base.regionalId));
  // S26: transferido para outro almoxarifado antes da aprovação: ele já vem escolhido.
  const almoxDefault = s.almoxarifadoId ?? almoxOrdenados.find((a) => a.regionalId === s.base.regionalId)?.id;

  // S34: quem aprova vê quando a base pediu pela última vez e quanto pediu de cada insumo.
  const anteriores = can(user, "solicitacoes.aprovar") ? await pedidosAnteriores(user, s, s.itens.map((i) => i.produtoId)) : null;

  // A9: plaqueta que não existe pode ser cadastrada na própria separação, por quem cadastra ativos.
  const opcoesAtivo = pode("separar") && ativosValem.length > 0 && can(user, "ativos.operar") ? await opcoesCadastroAtivo(user) : undefined;
  const cadastroAtivo = opcoesAtivo && { ...opcoesAtivo, baseId: opcoesAtivo.bases.find((b) => b.id === s.almoxarifadoId)?.id ?? "" };

  // S36: já saiu do almoxarifado: quem responde a base é a expedição.
  const paraExpedicao = await mensagemVaiParaExpedicao(db, s);

  const etapaAtual = ETAPAS.indexOf(s.status);
  const encerrada = s.status === "RECUSADA" || s.status === "CANCELADA";
  const voltar = pode("separar") || pode("iniciarSeparacao") ? { href: "/separacao", label: t("nav.separacao.label") } : { href: "/solicitacoes", label: t("solicitacoes.titulo") };

  return (
    <div className="space-y-4">
      <PageHeader
        title={number}
        description={t("solicitacoes.detalhe.pedidaPor", { base: `${s.base.code} · ${s.base.name}`, nome: s.createdBy.name, data: fmtDateTime(s.createdAt, t.locale) })}
        back={voltar}
        actions={
          s.almoxarifado &&
          (pode("separar") || s.status === "SEPARADA") &&
          allowed(user, "separar", s) && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={`/solicitacoes/${s.id}/guia`}>
                  <Printer /> {t("solicitacoes.detalhe.imprimirGuia")}
                </Link>
              </Button>
              {s.status === "EM_SEPARACAO" && (
                <Button asChild variant="outline">
                  <Link href={`/solicitacoes/${s.id}/etiqueta`}>
                    <Printer /> {t("solicitacoes.etiqueta.botao")}
                  </Link>
                </Button>
              )}
            </div>
          )
        }
      />
      {sp.nova === "1" && (
        <Alert className="border-success/40 bg-success/5">
          <AlertDescription className="font-medium text-foreground">{t("solicitacoes.detalhe.pedidoEnviado")}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={s.status} />
        <PriorityBadge priority={s.priority} />
        {s.partial && <span className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.parcialAviso")}</span>}
        {s.almoxarifado && <span className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.atendidaPor", { code: s.almoxarifado.code })}</span>}
        {s.status === "SEPARADA" && can(user, "expedicao.enviar") && (
          <Button asChild size="sm" className="ml-auto">
            <Link href={`/expedicao?pedido=${s.id}`}>
              <Truck /> {t("solicitacoes.detalhe.enviarPelaExpedicao")}
            </Link>
          </Button>
        )}
      </div>

      {/* Linha de progresso: o que a base acompanha (E9). */}
      {!encerrada && (
        <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {ETAPAS.map((e, i) => (
            <li
              key={e}
              className={cn(
                "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs",
                i < etapaAtual && "border-primary/40 text-foreground",
                i === etapaAtual && "border-primary bg-primary/10 font-semibold text-foreground",
                i > etapaAtual && "text-muted-foreground",
              )}
            >
              {i < etapaAtual && <Check className="size-3.5 text-primary" />}
              {statusText(t, e)}
            </li>
          ))}
        </ol>
      )}
      {encerrada && s.decisionNote && (
        <Alert variant="destructive">
          <AlertDescription>
            {statusText(t, s.status)}: {s.decisionNote}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          {anteriores && <UltimoPedido pedidos={anteriores.ultimos} outrasBases={anteriores.outrasBases} pessoa={s.createdBy.name} criadoEm={s.createdAt} />}
          {(s.itens.length > 0 || s.ativos.length === 0) && <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("solicitacoes.detalhe.col.insumo")}</TableHead>
                  <TableHead className="text-right">{t("solicitacoes.detalhe.col.pedido")}</TableHead>
                  <TableHead className="text-right">{t("solicitacoes.detalhe.col.aprovado")}</TableHead>
                  <TableHead className="text-right">{t("solicitacoes.detalhe.col.separado")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.itens.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="whitespace-normal">
                      <div className={cn(i.cancelledAt && "text-muted-foreground line-through")}>
                        <span className="font-medium">{i.produto.code}</span> {i.produto.name}
                        <span className="ml-1 text-xs text-muted-foreground">({i.produto.unit})</span>
                      </div>
                      {i.cancelledAt && (
                        <p className="text-xs text-destructive">
                          {t("solicitacoes.detalhe.itemCancelado")}: {i.cancelNote}
                        </p>
                      )}
                      {anteriores && !i.cancelledAt && <UltimaVez i={anteriores.porProduto.get(i.produtoId)} t={t} />}
                      {!i.cancelledAt && (podeEditarQtd || podeTirarItem || podeExcluirMeu) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                          {podeEditarQtd && <EditarQuantidadeForm id={s.id} action={editarQuantidadeAction} produtoId={i.produtoId} atual={i.requested} />}
                          {podeTirarItem && <CancelarItemForm id={s.id} action={cancelarItemAction} produtoId={i.produtoId} />}
                          {podeExcluirMeu && <ExcluirItemForm id={s.id} action={excluirItemAction} produtoId={i.produtoId} />}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", i.cancelledAt && "text-muted-foreground line-through")}>{i.requested}</TableCell>
                    <TableCell className="text-right tabular-nums">{i.cancelledAt ? "—" : (i.approved ?? "—")}</TableCell>
                    <TableCell className="text-right tabular-nums">{i.cancelledAt ? "—" : (i.separated ?? "—")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>}

          {solicitanteEdita && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("solicitacoes.detalhe.adicionarTitulo")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.adicionarAjuda")}</p>
              </CardHeader>
              <CardContent>
                <AdicionarItemForm id={s.id} action={adicionarItemAction} opcoes={opcoesAdicionar} aceitaTexto={s.base.type !== "FRANQUIA"} />
              </CardContent>
            </Card>
          )}
          {itensTravados && <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.itensTravados")}</p>}

          {/* A1: ativos pedidos junto, uma linha por peça; a plaqueta e a foto aparecem depois da separação. */}
          {s.ativos.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Laptop className="size-4" aria-hidden /> {t("ativos.pedido.titulo")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {s.ativos.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 py-2">
                      <div className="flex-1">
                        <p className={cn("font-medium", a.cancelledAt && "text-muted-foreground line-through")}>
                          {a.tipo.nome} {a.ativo && <span className="font-normal text-muted-foreground">{[a.ativo.marca, a.ativo.modelo].filter(Boolean).join(" ")}</span>}
                        </p>
                        {a.cancelledAt ? (
                          <p className="text-xs text-destructive">
                            {t("solicitacoes.detalhe.itemCancelado")}: {a.cancelNote}
                          </p>
                        ) : a.ativo ? (
                          <p className="font-mono text-xs">{can(user, "ativos.ver") ? <Link className="underline underline-offset-2" href={`/ativos/${a.ativo.id}`}>{a.ativo.plaqueta}</Link> : a.ativo.plaqueta}</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">{t("ativos.pedido.semPlaqueta")}</p>
                        )}
                        {!a.cancelledAt && podeTirarItem && <CancelarItemForm id={s.id} action={cancelarItemAction} ativo={a.id} />}
                        {!a.cancelledAt && podeExcluirMeu && <ExcluirItemForm id={s.id} action={excluirItemAction} ativo={a.id} />}
                      </div>
                      {a.ativo?.fotos[0] && (
                        <div className="w-24 overflow-hidden rounded-md border">
                          <FotoEnvio rota="/api/ativos/fotos" id={a.ativo.fotos[0].id} alt={t("ativos.separar.fotoDe", { tipo: a.tipo.nome })} arquivo={`${a.ativo.plaqueta}.jpg`} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {outros.length > 0 && (
            <Card className="gap-0 overflow-hidden border-warning/40 py-0">
              <CardHeader className="gap-1 border-b border-warning/30 bg-warning/5 py-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <TriangleAlert className="size-4 text-warning" aria-hidden />
                  {t("solicitacoes.detalhe.outrosTitulo")}
                  <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning tabular-nums">{outros.length}</span>
                </CardTitle>
                <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.outrosAjuda")}</p>
              </CardHeader>
              {/* Mesma tabela dos insumos acima: nome à esquerda, quantidade alinhada à direita, "Cancelar item" abaixo do nome. */}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("solicitacoes.detalhe.col.insumo")}</TableHead>
                    <TableHead className="w-28 text-right">{t("solicitacoes.detalhe.col.pedido")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {outros.map((o, i) => (
                    <TableRow key={i}>
                      <TableCell className="whitespace-normal">
                        <div className={cn("font-medium", o.cancelado && "text-muted-foreground line-through")}>{o.nome}</div>
                        {o.cancelado && (
                          <p className="text-xs text-destructive">
                            {t("solicitacoes.detalhe.itemCancelado")}: {o.cancelado.motivo}
                          </p>
                        )}
                        {!o.cancelado && (podeEditarQtd || podeTirarItem || podeExcluirMeu) && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {podeEditarQtd && <EditarQuantidadeForm id={s.id} action={editarQuantidadeAction} outro={i} atual={o.quantity} />}
                            {podeTirarItem && <CancelarItemForm id={s.id} action={cancelarItemAction} outro={i} />}
                            {podeExcluirMeu && <ExcluirItemForm id={s.id} action={excluirItemAction} outro={i} />}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className={cn("text-right align-top tabular-nums", o.cancelado && "text-muted-foreground line-through")}>{o.quantity}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}

          {s.peopleCount != null && (
            <p className="text-sm">
              <span className="font-medium">{t("solicitacoes.detalhe.pessoas")}</span> {s.peopleCount}
            </p>
          )}
          {s.prazoSemanas != null && (
            <p className="text-sm">
              <span className="font-medium">{t("solicitacoes.detalhe.prazo")}</span> {t(s.prazoSemanas === 1 ? "solicitacoes.detalhe.semana" : "solicitacoes.detalhe.semanas", { n: s.prazoSemanas })}
            </p>
          )}
          {s.priority === "URGENTE" ? (
            <Alert variant={s.notes ? "default" : "destructive"}>
              <TriangleAlert />
              <AlertDescription className="text-foreground">
                <span className="font-semibold">{t("solicitacoes.detalhe.motivoUrgencia")}</span> {s.notes || t("solicitacoes.detalhe.semMotivo")}
              </AlertDescription>
            </Alert>
          ) : (
            s.notes && (
              <p className="text-sm">
                <span className="font-medium">{t("solicitacoes.detalhe.observacao")}</span> {s.notes}
              </p>
            )
          )}

          {/* S35: prova do que foi separado. Na separação ela aparece no quadro de concluir. */}
          {s.fotosSeparacao.length > 0 && !pode("separar") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.fotoSeparacao.titulo")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-4">
                  {FOTOS_SEPARACAO.flatMap((tipo) => s.fotosSeparacao.filter((f) => f.tipo === tipo)).map((f) => {
                    const nome = t(f.tipo === "FECHADA" ? "solicitacoes.fotoSeparacao.tipo.FECHADA" : "solicitacoes.fotoSeparacao.tipo.INSUMOS");
                    return (
                      <figure key={f.id} className="w-64 max-w-full space-y-1">
                        <div className="overflow-hidden rounded-md border">
                          <FotoEnvio rota="/api/fotos-separacao" id={f.id} alt={`${nome} · ${number}`} arquivo={`separacao-${number}-${f.tipo.toLowerCase()}.jpg`} />
                        </div>
                        <figcaption className="text-sm">
                          <span className="font-medium">{nome}</span>
                          <span className="block text-xs text-muted-foreground">{fmtDateTime(f.createdAt, t.locale)}</span>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">{t("solicitacoes.fotoSeparacao.prazo", { n: FOTO_SEPARACAO_DIAS })}</p>
              </CardContent>
            </Card>
          )}

          {s.shippedAt && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Truck className="size-5" /> {t("solicitacoes.detalhe.envio")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>{t("solicitacoes.detalhe.enviadaEm", { data: fmtDateTime(s.shippedAt, t.locale) })}</p>
                {s.tripId && (
                  <p>
                    {t("solicitacoes.detalhe.idViagem")} <span className="font-mono">{s.tripId}</span>
                  </p>
                )}
                {s.volumes && <p>{t("solicitacoes.detalhe.volumes", { n: s.volumes })}</p>}
                {s.shippingNotes && <p>{s.shippingNotes}</p>}
                {s.shipmentPhotoId ? (
                  <div className="pt-2">
                    <p className="pb-1 font-medium">{t("solicitacoes.detalhe.fotoCarregamento")}</p>
                    <div className="w-64 max-w-full overflow-hidden rounded-md border">
                      <FotoEnvio id={s.shipmentPhotoId} alt={t("fotosEnvios.alt", { pedidos: formatNumber(s.number) })} arquivo={`envio-${formatNumber(s.number)}.jpg`} />
                    </div>
                  </div>
                ) : (
                  <p className="pt-2 text-xs text-muted-foreground">{t("fotosEnvios.apagada", { n: FOTO_ENVIO_DIAS })}</p>
                )}
                {s.receivedAt && <p className="pt-2 font-medium">{t("solicitacoes.detalhe.recebidaEm", { data: fmtDateTime(s.receivedAt, t.locale) })}</p>}
              </CardContent>
            </Card>
          )}

          {/* Mensagens: conversa entre a base e quem aprova, separa e envia (antes ficava no meio do histórico). */}
          <IrParaMensagens />
          <Card id="mensagens" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>{t("solicitacoes.detalhe.mensagens")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t(paraExpedicao ? "solicitacoes.detalhe.mensagensExpedicao" : "solicitacoes.detalhe.mensagensAjuda")}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                {s.eventos.filter((e) => e.type === "COMENTARIO").length === 0 && <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.semMensagens")}</p>}
                {s.eventos
                  .filter((e) => e.type === "COMENTARIO")
                  .map((e) => {
                    const minha = e.actorId === user.id;
                    const podeApagar = !e.apagadaEm && !user.suporte && (minha || can(user, "solicitacoes.liberar"));
                    return (
                      <div key={e.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${minha ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"}`}>
                        <p className="flex items-center gap-2 text-[11px] font-medium opacity-75">
                          <span className="flex-1">
                            {e.actor?.name ?? t("comum.sistema")} · {fmtDateTime(e.createdAt, t.locale)}
                          </span>
                          {podeApagar && <ApagarMensagem id={e.id} acao={apagarComentarioAction} />}
                        </p>
                        {e.apagadaEm ? (
                          <p className="italic opacity-75">{t("chat.msgApagada")}</p>
                        ) : (
                          <>
                            <MensagemEditavel id={e.id} texto={e.note} editada={!!e.editadaEm} podeEditar={minha && !user.suporte} acao={editarComentarioAction} />
                            <ChatAnexo id={e.anexoId} tipo={e.anexoTipo} apagado={t("chat.apagado")} />
                          </>
                        )}
                      </div>
                    );
                  })}
              </div>
              <ChatComposer action={comentarAction} hidden={{ id: s.id }} placeholder={t("solicitacoes.detalhe.mensagemPh")} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("solicitacoes.detalhe.historico")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ol className="space-y-2 text-sm">
                {s.eventos.filter((e) => e.type !== "COMENTARIO").map((e) => (
                  <li key={e.id} className="border-l-2 pl-3">
                    <p>
                      <span className="font-medium">
                        {e.type === "CRIADA"
                          ? t("solicitacoes.detalhe.criada")
                          : e.type === "COMENTARIO"
                            ? t("solicitacoes.detalhe.comentario")
                            : e.type === "ITEM_CANCELADO"
                              ? t("solicitacoes.detalhe.itemCanceladoEvento")
                              : e.type === "TRANSFERIDA"
                                ? t("solicitacoes.detalhe.transferidaEvento")
                              : e.type === "QUANTIDADE_ALTERADA"
                                ? t("solicitacoes.detalhe.quantidadeAlteradaEvento")
                              : e.type === "ITEM_ADICIONADO"
                                ? t("solicitacoes.detalhe.itemAdicionadoEvento")
                                : statusText(t, e.toStatus!)}
                      </span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {e.actor?.name ?? t("comum.sistema")} · {fmtDateTime(e.createdAt, t.locale)}
                      </span>
                    </p>
                    {e.note && <p className="text-muted-foreground">{e.note}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {/* S16: quem libera pode deixar a base pedir de novo com este pedido ainda em andamento. */}
          {can(user, "solicitacoes.liberar") && ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"].includes(s.status) && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.liberarNovoTitulo")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.liberarNovoTexto", { base: s.base.code })}</p>
              </CardHeader>
              <CardContent>
                <BotaoForm id={s.id} action={liberarNovoPedidoAction} label={t("solicitacoes.detalhe.liberarNovoBotao")} variant="outline" />
              </CardContent>
            </Card>
          )}
          {/* S26: Admin/Dev passa o pedido (aguardando aprovação) para o almoxarifado de outra regional. */}
          {can(user, "solicitacoes.liberar") && canAccessBase(user, s.base) && s.status === "PENDENTE" && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.transferirTitulo")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.transferirTexto")}</p>
              </CardHeader>
              <CardContent>
                <TransferirForm id={s.id} action={transferirAction} almoxarifados={(await almoxarifadosAtivos()).filter((a) => a.id !== s.almoxarifadoId).map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
              </CardContent>
            </Card>
          )}
          {/* S25: quem libera (Admin/Dev) pode voltar o pedido para uma etapa anterior e refazer. */}
          {can(user, "solicitacoes.liberar") && canAccessBase(user, s.base) && etapasParaVoltar(s.status).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.voltarTitulo")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("solicitacoes.detalhe.voltarTexto")}</p>
              </CardHeader>
              <CardContent>
                <VoltarEtapaForm id={s.id} action={voltarEtapaAction} etapas={etapasParaVoltar(s.status).map((e) => ({ value: e, label: statusText(t, e) }))} />
              </CardContent>
            </Card>
          )}
          {pode("aprovar") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.aprovar")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* S21: a chave faz o formulário recomeçar com a quantidade nova quando quem aprova edita o pedido. */}
                <QuantidadesForm
                  key={itensValem.map((i) => i.requested).join("-")}
                  id={s.id}
                  action={aprovarAction}
                  submitLabel={t("solicitacoes.detalhe.aprovarReservar")}
                  colLabel={t("solicitacoes.detalhe.aprovar")}
                  itens={itensValem.map((i) => ({ produtoId: i.produtoId, code: i.produto.code, name: i.produto.name, unit: i.produto.unit, max: i.requested }))}
                  almoxarifados={almoxOrdenados}
                  almoxDefault={almoxDefault}
                  disponivel={disponivel}
                />
                <TextoForm id={s.id} action={recusarAction} name="reason" label={t("solicitacoes.detalhe.ouRecusar")} submitLabel={t("solicitacoes.detalhe.recusar")} required variant="destructive" />
              </CardContent>
            </Card>
          )}

          {pode("iniciarSeparacao") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.separacao")}</CardTitle>
              </CardHeader>
              <CardContent>
                <BotaoForm id={s.id} action={iniciarSeparacaoAction} label={t("solicitacoes.detalhe.comecarSeparar")} />
              </CardContent>
            </Card>
          )}

          {pode("separar") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.concluirSeparacao")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-4 border-b pb-4">
                  {FOTOS_SEPARACAO.map((tipo) => (
                    <FotoSeparacao key={tipo} tipo={tipo} solicitacaoId={s.id} numero={number} fotoId={s.fotosSeparacao.find((f) => f.tipo === tipo)?.id ?? null} />
                  ))}
                  <p className="text-xs text-muted-foreground">{t("solicitacoes.fotoSeparacao.ajuda", { n: FOTO_SEPARACAO_DIAS })}</p>
                </div>
                <QuantidadesForm
                  id={s.id}
                  action={separarAction}
                  submitLabel={t("solicitacoes.detalhe.separadoEnviar")}
                  colLabel={t("solicitacoes.detalhe.col.separado")}
                  itens={itensAprovados.map((i) => ({ produtoId: i.produtoId, code: i.produto.code, name: i.produto.name, unit: i.produto.unit, max: i.approved! }))}
                  ativos={ativosValem.map((a) => ({ id: a.id, tipoId: a.tipoId, tipo: a.tipo.nome }))}
                  cadastroAtivo={cadastroAtivo}
                />
              </CardContent>
            </Card>
          )}

          {pode("enviar") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.expedicao")}</CardTitle>
              </CardHeader>
              <CardContent>
                <Button asChild>
                  <Link href={`/expedicao?pedido=${s.id}`}>
                    <Truck /> {t("solicitacoes.detalhe.confirmarEnvio")}
                  </Link>
                </Button>
              </CardContent>
            </Card>
          )}

          {pode("receber") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.chegou")}</CardTitle>
              </CardHeader>
              <CardContent>
                <TextoForm
                  id={s.id}
                  action={receberAction}
                  name="text"
                  label={t("solicitacoes.detalhe.observacaoOpc")}
                  placeholder={t("solicitacoes.detalhe.recebimentoPh")}
                  submitLabel={t("solicitacoes.detalhe.confirmarRecebimento")}
                />
              </CardContent>
            </Card>
          )}

          {pode("cancelar") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("solicitacoes.detalhe.cancelarPedido")}</CardTitle>
              </CardHeader>
              <CardContent>
                <TextoForm id={s.id} action={cancelarAction} name="reason" label={t("solicitacoes.detalhe.motivo")} submitLabel={t("solicitacoes.detalhe.cancelarPedido")} required variant="destructive" />
              </CardContent>
            </Card>
          )}

          <p className="text-xs text-muted-foreground">{t("solicitacoes.detalhe.prioridadeLinha", { p: prioridadeText(t, s.priority) })}</p>
        </div>
      </div>
    </div>
  );
}

/** S33: o que quem fez o pedido pode adicionar: o mesmo da tela de pedido (S11, franquia só lacre), menos o que já está nele. */
async function opcoesParaAdicionar(base: { type: string; regionalId: string }, noPedido: Set<string>) {
  const [produtos, cfg, saldos] = await Promise.all([produtosParaPedir({ lacres: base.type === "FRANQUIA" ? true : "todos" }), getPedidoSettings(), disponivelPorRegional()]);
  const disp = comEstoqueIlimitado(saldos, cfg.semTrava, produtos.map((p) => p.id))[base.regionalId] ?? {};
  return produtos.filter((p) => (disp[p.id] ?? 0) > 0 && !noPedido.has(p.id) && (base.type !== "FRANQUIA" || lacreDaFranquia(p))).map((p) => ({ value: p.id, label: p.name, hint: p.code, description: p.unit }));
}

/** S34: embaixo do insumo, quanto a base pediu dele da última vez. Nada quando nunca pediu. */
function UltimaVez({ i, t }: { i?: { requested: number; solicitacao: { createdAt: Date } }; t: Awaited<ReturnType<typeof getT>> }) {
  return i ? <p className="text-xs text-muted-foreground">{t("solicitacoes.ultimo.item", { n: i.requested, data: fmtDate(i.solicitacao.createdAt, t.locale) })}</p> : null;
}

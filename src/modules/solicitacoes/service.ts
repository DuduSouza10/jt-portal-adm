import "server-only";
import { lacreDaFranquia } from "./rules";
import { usarAnexo } from "@/modules/anexos/service";
import type { FotoSeparacaoTipo } from "./rules";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can, canAccessAlmoxarifado, canAccessBase, canAny } from "@/lib/permissions/check";
import { baixarReserva, entradaFranquia, estornarBaixa, estornarEntradaFranquia, liberarReserva, reservar, STOCK_TX } from "@/modules/estoque/api";
import { cancelarItemError, editarItensSolicitanteError, editarQuantidadeError, ETAPAS, formatNumber, planQuantities, STATUS_LABEL, TO, transitionError, voltarError, type Acao, type OutroItem } from "./rules";
import type { AdicionarItemInput, AprovarInput, CancelarItemInput, CriarInput, EditarQuantidadeInput, ExcluirItemInput, EnvioInput, SepararInput, TransferirInput, VoltarInput } from "./schemas";
import { notificar } from "./notify";
import { fotoNoFeishu, purgeOldFotosSeparacao, purgeOldShipmentPhotos } from "./fotos";
import * as limites from "./limites.service";
import { getPedidoSettings } from "@/lib/settings";
import { errorInfo, logger } from "@/lib/logger";
import { enviarAtivos, estornarAtivos, incluirNoPedido, receberAtivos, separarAtivos } from "@/modules/ativos/service";

type Tx = Prisma.TransactionClient;
type BaseRef = { id: string; regionalId: string };

const withBases = {
  base: true,
  almoxarifado: true,
  itens: { include: { produto: true }, orderBy: { produtoId: "asc" } },
  ativos: { include: { tipo: true }, orderBy: { id: "asc" } },
} as const satisfies Prisma.SolicitacaoInclude;
type Loaded = Prisma.SolicitacaoGetPayload<{ include: typeof withBases }>;

/** Pode ver a solicitação? Pela base (quem pede/aprova) ou pelo almoxarifado que atende (separação/expedição). */
export function canSee(user: CurrentUser, s: { base: BaseRef; almoxarifado: BaseRef | null }) {
  if (can(user, "solicitacoes.ver") && canAccessBase(user, s.base)) return true;
  return !!s.almoxarifado && canAny(user, ["expedicao.separar", "expedicao.enviar"]) && canAccessAlmoxarifado(user, s.almoxarifado);
}

/** Quem pode executar cada ação (além de o status permitir). */
export function allowed(user: CurrentUser, acao: Acao, s: { base: BaseRef; almoxarifado: BaseRef | null; createdById: string }) {
  const naBase = canAccessBase(user, s.base);
  const noAlmox = !!s.almoxarifado && canAccessAlmoxarifado(user, s.almoxarifado);
  switch (acao) {
    case "aprovar":
    case "recusar":
      return can(user, "solicitacoes.aprovar") && naBase;
    case "cancelar":
      return naBase && (can(user, "solicitacoes.aprovar") || s.createdById === user.id);
    case "iniciarSeparacao":
    case "separar":
      return can(user, "expedicao.separar") && noAlmox;
    case "enviar":
      return can(user, "expedicao.enviar") && noAlmox;
    case "receber":
      return can(user, "solicitacoes.criar") && naBase;
  }
}

/** S33: quem fez o pedido adiciona e exclui itens (o status, só aguardando aprovação, é conferido à parte). */
export function podeEditarItens(user: CurrentUser, s: { base: BaseRef; createdById: string }) {
  return s.createdById === user.id && can(user, "solicitacoes.criar") && canAccessBase(user, s.base);
}

async function load(tx: Tx, user: CurrentUser, id: string, acao: Acao) {
  const s = await tx.solicitacao.findUnique({ where: { id }, include: withBases });
  if (!s || !canSee(user, s)) throw new DomainError("Solicitação não encontrada.");
  if (!allowed(user, acao, s)) throw new DomainError("Você não tem permissão para isso.");
  const err = transitionError(acao, s.status, formatNumber(s.number));
  if (err) throw new DomainError(err);
  return s;
}

/**
 * Muda o status só se ninguém mudou antes (clique duplo, duas pessoas ao mesmo tempo):
 * o UPDATE confere o status lido. Grava o evento da linha do tempo e a auditoria na mesma transação.
 */
async function transition(
  tx: Tx,
  user: CurrentUser,
  s: Loaded,
  acao: Acao,
  data: Prisma.SolicitacaoUncheckedUpdateManyInput,
  note?: string | null,
) {
  const to = TO[acao];
  const r = await tx.solicitacao.updateMany({
    where: { id: s.id, status: s.status },
    data: { ...data, status: to, statusChangedAt: new Date() },
  });
  if (r.count !== 1) throw new DomainError(`${formatNumber(s.number)} acabou de ser alterada por outra pessoa. Recarregue a página.`);
  await tx.solicitacaoEvento.create({
    data: { solicitacaoId: s.id, type: "STATUS", fromStatus: s.status, toStatus: to, note: note ?? null, actorId: user.id },
  });
  await audit(
    {
      actorId: user.id,
      action: `solicitacao.${acao}`,
      entity: "Solicitacao",
      entityId: s.id,
      summary: `${formatNumber(s.number)} (${s.base.code}): ${s.status} → ${to}${note ? ` · ${note}` : ""}`,
    },
    tx,
  );
  // Sino + Feishu para "a outra parte" (S7). Na mesma transação: se a mudança falhar, nenhum aviso sai.
  await notificar(tx, s.id, { tipo: "status", from: s.status, to, nota: note, parcial: data.partial === true }, user);
}

/** Itens digitados fora do cadastro (texto livre), com a posição original (é ela que identifica o item ao cancelar). */
const listaOutros = (s: { outrosItens: unknown }) => (Array.isArray(s.outrosItens) ? (s.outrosItens as OutroItem[]) : []);
/** Pedido com itens digitados fora do cadastro que ainda valem (S17: os cancelados não contam). */
const temOutros = (s: { outrosItens: unknown }) => listaOutros(s).some((o) => !o.cancelado);
const temAtivos = (s: { ativos: { cancelledAt: Date | null }[] }) => s.ativos.some((a) => !a.cancelledAt);

function plan(linhas: Parameters<typeof planQuantities>[0], informado: Record<string, number>, etapa: string, permitirVazio = false) {
  try {
    return planQuantities(linhas, informado, { etapa, permitirVazio });
  } catch (e) {
    throw new DomainError((e as Error).message);
  }
}

/** S11: só pede o que o almoxarifado da regional da base tem disponível agora (a menos que a trava esteja desligada). */
async function conferirDisponivel(tx: Tx, semTrava: string[], base: BaseRef, itens: { produtoId: string; quantity: number }[], produtos: { id: string; code: string }[]) {
  if (semTrava.includes(base.regionalId) || itens.length === 0) return;
  const disp = await tx.stockBalance.findMany({
    where: { produtoId: { in: itens.map((i) => i.produtoId) }, base: { type: "ALMOXARIFADO", active: true, regionalId: base.regionalId } },
    select: { produtoId: true, quantity: true, reserved: true },
  });
  for (const it of itens) {
    const tem = disp.filter((d) => d.produtoId === it.produtoId).reduce((s, d) => s + Math.max(0, d.quantity - d.reserved), 0);
    if (it.quantity > tem) {
      const p = produtos.find((x) => x.id === it.produtoId)!;
      // Não diz quanto há: base e franquia não veem a quantidade em estoque.
      throw new DomainError(tem > 0 ? `${p.code}: quantidade acima do disponível no almoxarifado da sua regional.` : `${p.code}: sem estoque no almoxarifado da sua regional.`);
    }
  }
}

// ------------------------------------------------------------------ Base

export async function criar(user: CurrentUser, dados: Omit<CriarInput, "outros" | "ativos"> & Partial<Pick<CriarInput, "outros" | "ativos">>) {
  const input = { ...dados, outros: dados.outros ?? [], ativos: dados.ativos ?? [] };
  const cfg = await getPedidoSettings();
  return db.$transaction(async (tx) => {
    const base = await tx.base.findUnique({ where: { id: input.baseId }, include: { regional: { select: { code: true } } } });
    if (!base || !canAccessBase(user, base)) throw new DomainError("Base não encontrada.");
    await limites.lockBase(tx, base.id);
    if (!base.active) throw new DomainError(`A base ${base.code} está inativa.`);
    if (base.type === "ALMOXARIFADO") throw new DomainError("Almoxarifado não faz pedido de insumos.");

    const ids = [...new Set(input.itens.map((i) => i.produtoId))];
    if (ids.length !== input.itens.length) throw new DomainError("O mesmo produto aparece duas vezes. Junte as quantidades numa linha só.");
    const produtos = await tx.produto.findMany({ where: { id: { in: ids } } });
    if (produtos.length !== ids.length) throw new DomainError("Produto não encontrado.");
    const inativo = produtos.find((p) => !p.active);
    if (inativo) throw new DomainError(`${inativo.code} não está mais disponível para pedido.`);
    // S24 (decisão do Diogo, 2026-11-30; substitui a parte de insumos da S20): franquia só pede LACRES
    // (Door-to-Door/DZ e First Mile/FB). Nada de insumo, nem item fora do cadastro.
    if (base.type === "FRANQUIA" && (produtos.some((p) => !lacreDaFranquia(p)) || input.outros.length > 0 || input.ativos.length > 0))
      throw new DomainError("Franquia só pode pedir lacres. Use Solicitar lacres.");
    await conferirDisponivel(tx, cfg.semTrava, base, input.itens, produtos);
    // S1–S3 (regras do portal do Eduardo) e S20: ciclo, nº de pessoas e limite por produto.
    // S31: em SPN, a base diz se os insumos são para 1 ou 2 semanas.
    const agora = new Date();
    const prazo = limites.prazoDoPedido(user, base, cfg, input.prazoSemanas);
    await limites.checkBeforeCreate(tx, user, base, input.itens, produtos, input.peopleCount, cfg, agora, prazo);

    const s = await tx.solicitacao.create({
      data: {
        baseId: base.id,
        createdById: user.id,
        priority: input.priority,
        notes: input.notes,
        peopleCount: input.peopleCount ?? null,
        prazoSemanas: prazo,
        outrosItens: input.outros.length > 0 ? input.outros : undefined,
        itens: { create: input.itens.map((i) => ({ produtoId: i.produtoId, requested: i.quantity })) },
        eventos: { create: { type: "CRIADA", toStatus: "PENDENTE", actorId: user.id, note: input.notes } },
      },
    });
    await incluirNoPedido(tx, s.id, input.ativos);
    await audit(
      {
        actorId: user.id,
        action: "solicitacao.criar",
        entity: "Solicitacao",
        entityId: s.id,
        summary: `${formatNumber(s.number)} criada para ${base.code}: ${ids.length} produto(s)${input.outros.length > 0 ? ` + ${input.outros.length} fora do cadastro` : ""}${input.ativos.length > 0 ? ` + ${input.ativos.reduce((n, a) => n + a.quantity, 0)} ativo(s)` : ""}${input.priority === "URGENTE" ? " · URGENTE" : ""}`,
      },
      tx,
    );
    await limites.afterCreate(tx, user, base, s.id, produtos, cfg, agora, prazo);
    await notificar(tx, s.id, { tipo: "criada" }, user);
    return s;
  });
}

/**
 * Pedido que o sistema recusou: fica na auditoria com o motivo, para a equipe ver por que a base "não consegue pedir".
 * Não pode atrapalhar a resposta: se não der para gravar, a pessoa recebe o motivo do mesmo jeito.
 */
export async function registrarRecusa(user: CurrentUser, baseId: string, motivo: string) {
  try {
    const base = user.bases.find((b) => b.id === baseId) ?? (await db.base.findUnique({ where: { id: baseId }, select: { code: true } }));
    await audit({ actorId: user.id, action: "solicitacao.envioRecusado", entity: "Base", entityId: base ? baseId : null, summary: `Tentou pedir para ${base?.code ?? "—"} e o sistema recusou: ${motivo}` });
  } catch (e) {
    logger.warn("solicitacao.registrarRecusa", errorInfo(e));
  }
  return { error: motivo };
}

export async function receber(user: CurrentUser, id: string, note: string | null | undefined) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, id, "receber");
    await transition(tx, user, s, "receber", { receivedAt: new Date() }, note);
    await receberAtivos(tx, user, s.id);
    // Franquia controla o estoque dela (K7): o que recebeu entra no estoque da franquia.
    if (s.base.type === "FRANQUIA") await entradaFranquia(tx, { solicitacaoId: s.id, franquiaId: s.baseId, actorId: user.id });
  }, STOCK_TX);
}

export async function cancelar(user: CurrentUser, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, id, "cancelar");
    await transition(tx, user, s, "cancelar", { decisionNote: reason }, reason);
    await limites.onDropped(tx, s.id, user.id);
    if (s.status === "APROVADA") await liberarReserva(tx, { solicitacaoId: s.id, actorId: user.id });
  }, STOCK_TX);
}

export async function comentar(user: CurrentUser, id: string, text: string, anexoId?: string) {
  const s = await db.solicitacao.findUnique({ where: { id }, include: { base: true, almoxarifado: true } });
  if (!s || !canSee(user, s)) throw new DomainError("Solicitação não encontrada.");
  await db.$transaction(async (tx) => {
    // S25: foto ou áudio junto (some em 7 dias).
    const anexo = await usarAnexo(tx, user, anexoId);
    await tx.solicitacaoEvento.create({ data: { solicitacaoId: id, type: "COMENTARIO", note: text || null, actorId: user.id, ...anexo } });
    const aviso = text || (anexo?.anexoTipo === "audio" ? "🎤 Áudio" : "📷 Foto");
    await notificar(tx, id, { tipo: "comentario", texto: aviso }, user);
  });
}

/** Mensagem do chat do pedido, com o pedido (para conferir o alcance de quem mexe). */
async function mensagem(tx: Tx, user: CurrentUser, eventoId: string) {
  if (user.suporte) throw new DomainError("Modo suporte: só visualização. Nada foi alterado.");
  const e = await tx.solicitacaoEvento.findUnique({ where: { id: eventoId }, include: { solicitacao: { include: { base: true, almoxarifado: true } } } });
  if (!e || e.type !== "COMENTARIO" || !canSee(user, e.solicitacao)) throw new DomainError("Mensagem não encontrada.");
  return e;
}

/** Corrige o texto da própria mensagem. O aviso que já foi para o Feishu continua como estava. */
export async function editarComentario(user: CurrentUser, eventoId: string, texto: string) {
  const novo = texto.trim().slice(0, 1000);
  await db.$transaction(async (tx) => {
    const e = await mensagem(tx, user, eventoId);
    if (e.actorId !== user.id || e.apagadaEm) throw new DomainError("Só quem escreveu pode editar a mensagem.");
    if (!novo && !e.anexoId) throw new DomainError("Escreva a mensagem ou apague-a.");
    if (novo === (e.note ?? "")) return;
    await tx.solicitacaoEvento.update({ where: { id: e.id }, data: { note: novo || null, editadaEm: new Date() } });
    await audit({ actorId: user.id, action: "solicitacao.editarMensagem", entity: "Solicitacao", entityId: e.solicitacaoId, summary: `Editou uma mensagem em ${formatNumber(e.solicitacao.number)}` }, tx);
  });
}

/** Apaga a mensagem: quem escreveu, ou quem pode voltar etapa (Admin/Dev), para moderar. Fica "Mensagem apagada". */
export async function apagarComentario(user: CurrentUser, eventoId: string) {
  await db.$transaction(async (tx) => {
    const e = await mensagem(tx, user, eventoId);
    if (e.actorId !== user.id && !can(user, "solicitacoes.liberar")) throw new DomainError("Só quem escreveu pode apagar a mensagem.");
    if (e.apagadaEm) return;
    await tx.solicitacaoEvento.update({ where: { id: e.id }, data: { note: null, anexoId: null, anexoTipo: null, apagadaEm: new Date() } });
    await audit({ actorId: user.id, action: "solicitacao.apagarMensagem", entity: "Solicitacao", entityId: e.solicitacaoId, summary: `Apagou uma mensagem em ${formatNumber(e.solicitacao.number)}` }, tx);
  });
}

// ------------------------------------------------------------------ Aprovação

export async function aprovar(user: CurrentUser, input: AprovarInput) {
  const cfg = await getPedidoSettings();
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, input.id, "aprovar");
    const almox = await tx.base.findUnique({ where: { id: input.almoxarifadoId } });
    if (!almox || almox.type !== "ALMOXARIFADO" || !almox.active) throw new DomainError("Almoxarifado inválido.");

    // S17: item cancelado não entra na aprovação (fica com 0 aprovado).
    const ativos = s.itens.filter((i) => !i.cancelledAt);
    const { quantities } = plan(
      ativos.map((i) => ({ produtoId: i.produtoId, label: i.produto.code, max: i.requested })),
      input.quantidades,
      "aprovado",
      temOutros(s) || temAtivos(s),
    );
    for (const it of ativos) await tx.solicitacaoItem.update({ where: { id: it.id }, data: { approved: quantities.get(it.produtoId)! } });

    await transition(
      tx,
      user,
      s,
      "aprovar",
      { almoxarifadoId: almox.id, approvedAt: new Date(), decisionNote: input.note },
      [`Atendida por ${almox.code}`, input.note].filter(Boolean).join(" · "),
    );
    const reservas = [...quantities].filter(([, q]) => q > 0).map(([produtoId, quantity]) => ({ produtoId, quantity }));
    // Pedido só com itens digitados (fora do cadastro) não tem estoque a reservar.
    if (reservas.length > 0) await reservar(tx, { solicitacaoId: s.id, almoxarifadoId: almox.id, actorId: user.id, itens: reservas, semSaldo: cfg.semTrava.includes(almox.regionalId) });
  }, STOCK_TX);
}

export async function recusar(user: CurrentUser, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, id, "recusar");
    await transition(tx, user, s, "recusar", { decisionNote: reason }, reason);
    await limites.onDropped(tx, s.id, user.id);
  });
}

/**
 * S17: quem aprova tira UM item do pedido enquanto ele aguarda aprovação, com motivo, e o solicitante é avisado.
 * O item fica no histórico (riscado, com o motivo), mas deixa de contar para estoque, limite e envio.
 * Não dá para tirar o último item que sobrou (nesse caso é Recusar ou Cancelar pedido).
 * Depois da aprovação o estoque já está reservado: tirar item aí exigiria liberar a reserva item a item (não feito).
 */
export async function cancelarItem(user: CurrentUser, input: CancelarItemInput) {
  return tirarItem(user, input, input.reason, "aprovador");
}

/**
 * S33: quem fez o pedido exclui um item enquanto ele aguarda aprovação. Sem motivo; fica riscado no pedido como
 * "Excluído pelo solicitante". Mesmas regras do S17 (não tira o último item; depois da aprovação, não dá mais).
 */
export async function excluirItem(user: CurrentUser, input: ExcluirItemInput) {
  return tirarItem(user, input, "Excluído pelo solicitante", "solicitante");
}

async function tirarItem(user: CurrentUser, input: ExcluirItemInput, motivo: string, quem: "aprovador" | "solicitante") {
  return db.$transaction(async (tx) => {
    // Duas pessoas cancelando itens do mesmo pedido ao mesmo tempo não podem sobrescrever a lista de itens digitados.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pedido-item:${input.id}`}, 0))`;
    const s = await tx.solicitacao.findUnique({ where: { id: input.id }, include: withBases });
    if (!s || !canSee(user, s)) throw new DomainError("Solicitação não encontrada.");
    if (quem === "aprovador" ? !allowed(user, "aprovar", s) : !podeEditarItens(user, s)) throw new DomainError("Você não tem permissão para isso.");
    const number = formatNumber(s.number);
    const errSolicitante = quem === "solicitante" ? editarItensSolicitanteError(s.status, number) : null;
    if (errSolicitante) throw new DomainError(errSolicitante);
    const outros = listaOutros(s);
    const ativos = [...s.itens, ...s.ativos].filter((i) => !i.cancelledAt).length + outros.filter((o) => !o.cancelado).length;
    // Primeiro o status e se o item existe/já foi tirado; só depois "é o último que sobrou".
    const errStatus = cancelarItemError(s.status, number, 2);
    if (errStatus) throw new DomainError(errStatus);
    const alvo = input.produtoId ? s.itens.find((i) => i.produtoId === input.produtoId) : input.ativo ? s.ativos.find((a) => a.id === input.ativo) : outros[input.outro!];
    if (!alvo) throw new DomainError("Item não encontrado neste pedido.");
    if ("cancelledAt" in alvo ? alvo.cancelledAt : alvo.cancelado) throw new DomainError("Este item já foi cancelado.");
    const errUltimo = cancelarItemError(s.status, number, ativos);
    if (errUltimo) throw new DomainError(errUltimo);

    const agora = new Date();
    let nome: string;
    if (input.produtoId) {
      const it = alvo as (typeof s.itens)[number];
      await tx.solicitacaoItem.update({ where: { id: it.id }, data: { cancelledAt: agora, cancelNote: motivo, approved: 0 } });
      // Se este item fez o produto atingir o limite, o bloqueio automático cai: o item não foi atendido.
      await tx.bloqueioProduto.updateMany({
        where: { sourceSolicitacaoId: s.id, produtoId: it.produtoId, revokedAt: null },
        data: { revokedAt: agora, updatedById: user.id },
      });
      nome = `${it.produto.code} ${it.produto.name} (${it.requested} ${it.produto.unit})`;
    } else if (input.ativo) {
      const a = alvo as (typeof s.ativos)[number];
      await tx.solicitacaoAtivo.update({ where: { id: a.id }, data: { cancelledAt: agora, cancelNote: motivo } });
      nome = a.tipo.nome;
    } else {
      const o = alvo as OutroItem;
      const novo = outros.map((x, i) => (i === input.outro ? { ...x, cancelado: { motivo, em: agora.toISOString() } } : x));
      await tx.solicitacao.update({ where: { id: s.id }, data: { outrosItens: novo } });
      nome = `${o.nome} (${o.quantity})`;
    }
    await tx.solicitacaoEvento.create({
      data: { solicitacaoId: s.id, type: "ITEM_CANCELADO", note: `${nome}: ${motivo}`, actorId: user.id },
    });
    await audit(
      { actorId: user.id, action: quem === "aprovador" ? "solicitacao.cancelarItem" : "solicitacao.excluirItem", entity: "Solicitacao", entityId: s.id, summary: `${number} (${s.base.code}): item ${quem === "aprovador" ? "cancelado" : "excluído pelo solicitante"}, ${nome} · ${motivo}` },
      tx,
    );
    // Quem pediu é avisado quando quem aprova tira um item; quando é ele mesmo, não há a quem avisar.
    if (quem === "aprovador") await notificar(tx, s.id, { tipo: "itemCancelado", item: nome, motivo }, user);
  });
}

/**
 * S33: quem fez o pedido adiciona um item enquanto ele aguarda aprovação. Valem as mesmas regras do pedido novo para
 * o item: produto ativo, franquia só lacre, S11 (disponível no almoxarifado da regional) e S3 (bloqueio e limite).
 * Item do cadastro que já está no pedido não entra de novo; o que foi excluído volta com a quantidade nova.
 */
export async function adicionarItem(user: CurrentUser, input: AdicionarItemInput) {
  const cfg = await getPedidoSettings();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pedido-item:${input.id}`}, 0))`;
    const s = await tx.solicitacao.findUnique({ where: { id: input.id }, include: withBases });
    if (!s || !canSee(user, s)) throw new DomainError("Solicitação não encontrada.");
    if (!podeEditarItens(user, s)) throw new DomainError("Você não tem permissão para isso.");
    const number = formatNumber(s.number);
    const err = editarItensSolicitanteError(s.status, number);
    if (err) throw new DomainError(err);
    // Mesma trava do pedido novo: o limite do período não é furado por dois envios ao mesmo tempo.
    await limites.lockBase(tx, s.base.id);
    const agora = new Date();
    let nome: string;
    if (input.produtoId) {
      const p = await tx.produto.findUnique({ where: { id: input.produtoId } });
      if (!p) throw new DomainError("Produto não encontrado.");
      if (!p.active) throw new DomainError(`${p.code} não está mais disponível para pedido.`);
      if (s.base.type === "FRANQUIA" && !lacreDaFranquia(p)) throw new DomainError("Franquia só pode pedir lacres. Use Solicitar lacres.");
      const existente = s.itens.find((i) => i.produtoId === p.id);
      if (existente && !existente.cancelledAt) throw new DomainError(`${p.code} já está no pedido.`);
      const item = { produtoId: p.id, quantity: input.quantity };
      await conferirDisponivel(tx, cfg.semTrava, s.base, [item], [p]);
      await limites.checkLimitesProdutos(tx, user, s.base, [item], [p], cfg, agora);
      if (existente) await tx.solicitacaoItem.update({ where: { id: existente.id }, data: { requested: input.quantity, cancelledAt: null, cancelNote: null, approved: null } });
      else await tx.solicitacaoItem.create({ data: { solicitacaoId: s.id, produtoId: p.id, requested: input.quantity } });
      await limites.bloquearAtingidos(tx, user, s.base, s.id, [p], cfg, agora);
      nome = `${p.code} ${p.name} (${input.quantity} ${p.unit})`;
    } else {
      if (s.base.type === "FRANQUIA") throw new DomainError("Franquia só pode pedir lacres. Use Solicitar lacres.");
      const outros = listaOutros(s);
      const novoNome = input.outro!.replace(/\s+/g, " ").trim();
      const igual = (x: string) => x.trim().toLocaleLowerCase("pt-BR") === novoNome.toLocaleLowerCase("pt-BR");
      if (outros.some((o) => !o.cancelado && igual(o.nome))) throw new DomainError(`${novoNome} já está no pedido.`);
      if (outros.length >= 30) throw new DomainError("Máximo de 30 itens fora do cadastro por pedido.");
      await tx.solicitacao.update({ where: { id: s.id }, data: { outrosItens: [...outros, { nome: novoNome, quantity: input.quantity }] } });
      nome = `${novoNome} (${input.quantity}, fora do cadastro)`;
    }
    await tx.solicitacaoEvento.create({ data: { solicitacaoId: s.id, type: "ITEM_ADICIONADO", note: nome, actorId: user.id } });
    await audit({ actorId: user.id, action: "solicitacao.adicionarItem", entity: "Solicitacao", entityId: s.id, summary: `${number} (${s.base.code}): item adicionado pelo solicitante, ${nome}` }, tx);
  });
}

/**
 * S21: quem aprova muda a quantidade pedida de UM item enquanto o pedido aguarda aprovação (para mais ou para menos),
 * sem justificativa. Fica no histórico do pedido (quem, quando, de → para) para todos que abrirem o pedido.
 * Antes da aprovação não há reserva de estoque, então basta gravar a nova quantidade: a aprovação, o limite e o envio
 * já partem dela.
 */
export async function editarQuantidade(user: CurrentUser, input: EditarQuantidadeInput) {
  return db.$transaction(async (tx) => {
    // Mesmo trava do cancelar item: edições simultâneas não sobrescrevem a lista de itens digitados.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pedido-item:${input.id}`}, 0))`;
    const s = await tx.solicitacao.findUnique({ where: { id: input.id }, include: withBases });
    if (!s || !canSee(user, s)) throw new DomainError("Solicitação não encontrada.");
    if (!allowed(user, "aprovar", s)) throw new DomainError("Você não tem permissão para isso.");
    const number = formatNumber(s.number);
    const outros = listaOutros(s);
    const alvo = input.produtoId ? s.itens.find((i) => i.produtoId === input.produtoId) : outros[input.outro!];
    if (!alvo) throw new DomainError("Item não encontrado neste pedido.");
    if ("cancelledAt" in alvo ? alvo.cancelledAt : alvo.cancelado) throw new DomainError("Este item já foi cancelado.");
    const atual = "requested" in alvo ? alvo.requested : alvo.quantity;
    const err = editarQuantidadeError(s.status, number, atual, input.quantity);
    if (err) throw new DomainError(err);

    let nome: string;
    if (input.produtoId) {
      const it = alvo as (typeof s.itens)[number];
      await tx.solicitacaoItem.update({ where: { id: it.id }, data: { requested: input.quantity } });
      nome = `${it.produto.code} ${it.produto.name} (${it.produto.unit})`;
    } else {
      const o = alvo as OutroItem;
      const novo = outros.map((x, i) => (i === input.outro ? { ...x, quantity: input.quantity } : x));
      await tx.solicitacao.update({ where: { id: s.id }, data: { outrosItens: novo } });
      nome = o.nome;
    }
    const resumo = `${nome}: ${atual} → ${input.quantity}`;
    await tx.solicitacaoEvento.create({ data: { solicitacaoId: s.id, type: "QUANTIDADE_ALTERADA", note: resumo, actorId: user.id } });
    await audit(
      { actorId: user.id, action: "solicitacao.editarQuantidade", entity: "Solicitacao", entityId: s.id, summary: `${number} (${s.base.code}): quantidade alterada, ${resumo}` },
      tx,
    );
  });
}

// ------------------------------------------------------------------ Separação (almoxarifado)

export async function iniciarSeparacao(user: CurrentUser, id: string) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, id, "iniciarSeparacao");
    await transition(tx, user, s, "iniciarSeparacao", { separationAt: new Date() });
  });
}

export async function separar(user: CurrentUser, input: Omit<SepararInput, "ativos"> & Partial<Pick<SepararInput, "ativos">>) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, input.id, "separar");
    const linhas = s.itens
      .filter((i) => (i.approved ?? 0) > 0)
      .map((i) => ({ produtoId: i.produtoId, label: i.produto.code, max: i.approved! }));
    const { quantities, partial } = plan(linhas, input.quantidades, "separado", temOutros(s) || temAtivos(s));
    for (const it of s.itens) await tx.solicitacaoItem.update({ where: { id: it.id }, data: { separated: quantities.get(it.produtoId) ?? 0 } });
    await separarAtivos(tx, user, s.id, input.ativos ?? []);
    const now = new Date();
    await transition(
      tx,
      user,
      s,
      "separar",
      { separatedAt: now, separationAt: s.separationAt ?? now, partial },
      partial ? "Separada com menos itens que o aprovado (parcial)." : null,
    );
  });
}

// ------------------------------------------------------------------ Expedição

/** Bipou a guia: acha o pedido e diz se ele pode ser enviado agora. */
export async function lookupParaEnvio(user: CurrentUser, code: { id: string } | { number: number }) {
  const s = await db.solicitacao.findFirst({
    where: "id" in code ? { id: code.id } : { number: code.number },
    include: { base: true, almoxarifado: true },
  });
  if (!s || !canSee(user, s)) throw new DomainError("Pedido não encontrado.");
  if (!s.almoxarifado || !canAccessAlmoxarifado(user, s.almoxarifado)) throw new DomainError(`${formatNumber(s.number)} é de outro almoxarifado.`);
  const err = transitionError("enviar", s.status, formatNumber(s.number));
  if (err) throw new DomainError(err);
  return s.id;
}

/** Envio de UM pedido do lote. Baixa do estoque o que foi separado e libera o resto da reserva. */
async function enviarUm(user: CurrentUser, id: string, data: EnvioInput & { photoId: string; volumesDeste?: number }) {
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, id, "enviar");
    const info = [`Viagem: ${data.tripId}`, data.volumesDeste && `${data.volumesDeste} volume(s)`, data.shippingNotes]
      .filter(Boolean)
      .join(" · ");
    const shippedAt = new Date();
    await limites.onShipped(tx, s.id, s.baseId, shippedAt);
    await transition(
      tx,
      user,
      s,
      "enviar",
      {
        shippedAt,
        tripId: data.tripId,
        shipmentPhotoId: data.photoId,
        volumes: data.volumesDeste ?? null,
        shippingNotes: data.shippingNotes,
      },
      info,
    );
    // A3: saiu para a base, então o ativo já passa para a base e para o nome de quem pediu.
    await enviarAtivos(tx, user, s);
    // Sem itens do cadastro (pedido só com texto livre) não há reserva para baixar.
    if (s.itens.some((i) => (i.approved ?? 0) > 0)) {
      await baixarReserva(tx, {
        solicitacaoId: s.id,
        actorId: user.id,
        enviados: s.itens.filter((i) => (i.approved ?? 0) > 0).map((i) => ({ produtoId: i.produtoId, quantity: i.separated ?? 0 })),
      });
    }
    // Custo de cada item no envio (custo médio do almoxarifado, gravado na baixa): base do gasto por base.
    const baixas = await tx.stockMovement.findMany({
      where: { refType: "solicitacao", refId: s.id, type: "SAIDA" },
      select: { produtoId: true, unitCost: true },
      orderBy: { createdAt: "desc" }, // S25: depois de um estorno há mais de uma baixa; vale a mais recente
    });
    for (const b of baixas) {
      const item = s.itens.find((i) => i.produtoId === b.produtoId);
      if (item && b.unitCost != null) await tx.solicitacaoItem.update({ where: { id: item.id }, data: { unitCost: b.unitCost } });
    }
    return formatNumber(s.number);
  }, STOCK_TX);
}

// ------------------------------------------------------------------ Voltar etapa (S25)

/**
 * S25: Admin/Dev (`solicitacoes.liberar`) volta o pedido para uma etapa anterior, para refazer o que foi feito errado.
 * Desfaz o que cada etapa deixou: recebimento (estoque da franquia), envio (baixa do estoque, viagem e foto), separação
 * (quantidades separadas) e aprovação (reserva do estoque, almoxarifado e quantidades aprovadas). Tudo na mesma
 * transação: se o estoque não permitir (ex.: a franquia já usou o que recebeu), nada muda.
 */
export async function voltarEtapa(user: CurrentUser, input: VoltarInput) {
  return db.$transaction(async (tx) => {
    if (!can(user, "solicitacoes.liberar")) throw new DomainError("Você não tem permissão para isso.");
    const s = await tx.solicitacao.findUnique({ where: { id: input.id }, include: withBases });
    if (!s || !canAccessBase(user, s.base)) throw new DomainError("Solicitação não encontrada.");
    const numero = formatNumber(s.number);
    const err = voltarError(s.status, input.para, numero);
    if (err) throw new DomainError(err);

    const de = ETAPAS.indexOf(s.status);
    const para = ETAPAS.indexOf(input.para);
    const resumo = `Voltou de "${STATUS_LABEL[s.status]}" para "${STATUS_LABEL[input.para]}"`;
    const motivoEstoque = `${resumo} (${numero})`;
    const temReserva = s.itens.some((i) => (i.approved ?? 0) > 0); // pedido só com texto livre não mexe em estoque

    // Estoque, do fim para o começo: primeiro o recebimento, depois o envio, por fim a reserva.
    if (de >= 5 && para < 5 && s.base.type === "FRANQUIA") await estornarEntradaFranquia(tx, { solicitacaoId: s.id, actorId: user.id, motivo: motivoEstoque });
    if (de >= 4 && para < 4 && temReserva) await estornarBaixa(tx, { solicitacaoId: s.id, actorId: user.id, manterReserva: para > 0, motivo: motivoEstoque });
    if (de < 4 && para === 0) await liberarReserva(tx, { solicitacaoId: s.id, actorId: user.id });

    if (de >= 3) await estornarAtivos(tx, user, s, de, para, resumo);

    // O que cada etapa que ficou para trás tinha gravado no pedido.
    const data: Prisma.SolicitacaoUncheckedUpdateManyInput = { status: input.para, statusChangedAt: new Date() };
    if (de >= 5) data.receivedAt = null;
    if (de >= 4 && para < 4) Object.assign(data, { shippedAt: null, tripId: null, shipmentPhotoId: null, volumes: null, shippingNotes: null });
    if (de >= 3 && para < 3) Object.assign(data, { separatedAt: null, partial: false });
    if (de >= 2 && para < 2) data.separationAt = null;
    if (para === 0) Object.assign(data, { approvedAt: null, almoxarifadoId: null, decisionNote: null });
    const r = await tx.solicitacao.updateMany({ where: { id: s.id, status: s.status }, data });
    if (r.count !== 1) throw new DomainError(`${numero} acabou de ser alterada por outra pessoa. Recarregue a página.`);

    if (de >= 4 && para < 4) await tx.solicitacaoItem.updateMany({ where: { solicitacaoId: s.id }, data: { unitCost: null } });
    if (de >= 3 && para < 3) await tx.solicitacaoItem.updateMany({ where: { solicitacaoId: s.id }, data: { separated: null } });
    if (para === 0) await tx.solicitacaoItem.updateMany({ where: { solicitacaoId: s.id }, data: { approved: null } });

    await tx.solicitacaoEvento.create({
      data: { solicitacaoId: s.id, type: "STATUS", fromStatus: s.status, toStatus: input.para, note: [resumo, input.note].filter(Boolean).join(" · "), actorId: user.id },
    });
    await audit(
      { actorId: user.id, action: "solicitacao.voltar", entity: "Solicitacao", entityId: s.id, summary: `${numero} (${s.base.code}): ${s.status} → ${input.para} (voltou etapa)${input.note ? ` · ${input.note}` : ""}` },
      tx,
    );
    await notificar(tx, s.id, { tipo: "voltou", from: s.status, to: input.para, nota: input.note }, user);
    return numero;
  }, STOCK_TX);
}

export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Confirma o envio de um ou mais pedidos que foram juntos na mesma viagem: grava a foto uma vez
 * e marca cada pedido como enviado. Um pedido que falhar (ex.: já enviado por outra pessoa) não trava os outros.
 */
export async function enviarLote(user: CurrentUser, input: EnvioInput, photo: { mime: string; data: Uint8Array }) {
  if (!PHOTO_TYPES.includes(photo.mime)) throw new DomainError("A foto precisa ser JPG, PNG ou WEBP.");
  if (photo.data.byteLength > MAX_PHOTO_BYTES) throw new DomainError("Foto grande demais (máximo 3 MB).");
  const ids = [...new Set(input.ids)];
  await purgeOldShipmentPhotos();
  const feishuImageKey = await fotoNoFeishu(photo); // antes dos pedidos: o aviso de cada um já sai com a foto
  const saved = await db.shipmentPhoto.create({ data: { mime: photo.mime, data: Buffer.from(photo.data), feishuImageKey }, select: { id: true } });
  const shipped: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    try {
      shipped.push(await enviarUm(user, id, { ...input, photoId: saved.id, volumesDeste: ids.length === 1 ? input.volumes : undefined }));
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      failed.push({ id, error: e.message });
    }
  }
  if (!shipped.length) await db.shipmentPhoto.delete({ where: { id: saved.id } });
  return { shipped, failed };
}

/** Foto do envio: só para quem pode ver algum pedido daquela viagem. */
export async function loadPhoto(user: CurrentUser, id: string) {
  const photo = await db.shipmentPhoto.findUnique({
    where: { id },
    include: { solicitacoes: { include: { base: true, almoxarifado: true } } },
  });
  if (!photo || !photo.solicitacoes.some((s) => canSee(user, s))) return null;
  return { mime: photo.mime, data: photo.data };
}

// ------------------------------------------------------------------ Foto da separação (S35)

const NOME_FOTO: Record<FotoSeparacaoTipo, string> = { INSUMOS: "dos insumos separados", FECHADA: "da caixa fechada" };

/** Guarda (ou troca) uma das fotos do pedido separado. Só quem separa este pedido, e só até mandar para a expedição. */
export async function salvarFotoSeparacao(user: CurrentUser, solicitacaoId: string, tipo: FotoSeparacaoTipo, photo: { mime: string; data: Uint8Array }) {
  if (!PHOTO_TYPES.includes(photo.mime)) throw new DomainError("A foto precisa ser JPG, PNG ou WEBP.");
  if (photo.data.byteLength > MAX_PHOTO_BYTES) throw new DomainError("Foto grande demais (máximo 3 MB).");
  await purgeOldFotosSeparacao();
  return db.$transaction(async (tx) => {
    const s = await load(tx, user, solicitacaoId, "separar");
    // Apaga e cria (em vez de trocar o conteúdo): o endereço muda e o navegador não mostra a antiga.
    const { count } = await tx.fotoSeparacao.deleteMany({ where: { solicitacaoId, tipo } });
    const nova = await tx.fotoSeparacao.create({ data: { solicitacaoId, tipo, mime: photo.mime, data: Buffer.from(photo.data), createdById: user.id }, select: { id: true } });
    await audit({ actorId: user.id, action: "solicitacao.fotoSeparacao", entity: "Solicitacao", entityId: s.id, summary: `${count ? "Trocou" : "Tirou"} a foto ${NOME_FOTO[tipo]} de ${formatNumber(s.number)}` }, tx);
    return nova;
  });
}

export async function removerFotoSeparacao(user: CurrentUser, solicitacaoId: string, tipo: FotoSeparacaoTipo) {
  await db.$transaction(async (tx) => {
    const s = await load(tx, user, solicitacaoId, "separar");
    const { count } = await tx.fotoSeparacao.deleteMany({ where: { solicitacaoId, tipo } });
    if (count) await audit({ actorId: user.id, action: "solicitacao.fotoSeparacao", entity: "Solicitacao", entityId: s.id, summary: `Removeu a foto ${NOME_FOTO[tipo]} de ${formatNumber(s.number)}` }, tx);
  });
}

/** Abre para quem pode ver o pedido (a base vê a do próprio pedido). */
export async function loadFotoSeparacao(user: CurrentUser, id: string) {
  const f = await db.fotoSeparacao.findUnique({ where: { id }, include: { solicitacao: { include: { base: true, almoxarifado: true } } } });
  return f && canSee(user, f.solicitacao) ? { mime: f.mime, data: f.data } : null;
}

// ------------------------------------------------------------------ Transferir para outra regional (S26)

/**
 * S26: Admin/Dev (`solicitacoes.liberar`) passa um pedido que ainda aguarda aprovação para o almoxarifado de outra
 * regional atender (ex.: a base é de MG, mas quem atende é SPN). A base continua a mesma; o pedido passa a aparecer na
 * regional do almoxarifado (selo e filtro da lista) e a aprovação já vem com esse almoxarifado escolhido.
 */
export async function transferirAlmoxarifado(user: CurrentUser, input: TransferirInput) {
  return db.$transaction(async (tx) => {
    if (!can(user, "solicitacoes.liberar")) throw new DomainError("Você não tem permissão para isso.");
    const s = await tx.solicitacao.findUnique({ where: { id: input.id }, include: { ...withBases, base: { include: { regional: { select: { code: true } } } }, almoxarifado: { include: { regional: { select: { code: true } } } } } });
    if (!s || !canAccessBase(user, s.base)) throw new DomainError("Solicitação não encontrada.");
    const numero = formatNumber(s.number);
    if (s.status !== "PENDENTE") throw new DomainError(`${numero} já saiu de "Aguardando aprovação". Use Voltar etapa antes de transferir.`);
    const novo = await tx.base.findFirst({ where: { id: input.almoxarifadoId, active: true, type: "ALMOXARIFADO" }, include: { regional: { select: { code: true } } } });
    if (!novo) throw new DomainError("Escolha o almoxarifado que vai atender.");
    if (novo.id === s.almoxarifadoId) throw new DomainError("O pedido já está com este almoxarifado.");
    const r = await tx.solicitacao.updateMany({ where: { id: s.id, status: "PENDENTE" }, data: { almoxarifadoId: novo.id } });
    if (r.count !== 1) throw new DomainError(`${numero} acabou de ser alterada por outra pessoa. Recarregue a página.`);
    const de = s.almoxarifado?.regional.code ?? s.base.regional.code;
    const resumo = `Atendimento passou de ${de} para ${novo.regional.code} (${novo.code})`;
    await tx.solicitacaoEvento.create({ data: { solicitacaoId: s.id, type: "TRANSFERIDA", note: [resumo, input.note].filter(Boolean).join(" · "), actorId: user.id } });
    await audit({ actorId: user.id, action: "solicitacao.transferir", entity: "Solicitacao", entityId: s.id, summary: `${numero} (${s.base.code}): ${resumo}${input.note ? ` · ${input.note}` : ""}` }, tx);
    return numero;
  });
}

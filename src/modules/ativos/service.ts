import "server-only";
import type { AtivoMovTipo, AtivoStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can, canAccessBase } from "@/lib/permissions/check";
import { erroParaSeparar, simularFeishu, type StatusMatriz } from "./rules";
import type { CadastrarAtivoInput, SepararAtivoInput } from "./schemas";

type Tx = Prisma.TransactionClient;

const comTudo = { tipo: true, base: true, responsavel: { select: { id: true, name: true, feishuOpenId: true } } } as const satisfies Prisma.AtivoInclude;
type AtivoCompleto = Prisma.AtivoGetPayload<{ include: typeof comTudo }>;

const retrato = (a: AtivoCompleto, antesDeReservar: AtivoStatus) => ({
  centroCusto: a.base.centroCusto,
  baseCode: a.base.code,
  status: (a.status === "RESERVADO" ? antesDeReservar : a.status) as StatusMatriz,
  pessoa: a.responsavel && { nome: a.responsavel.name, feishuOpenId: a.responsavel.feishuOpenId },
});

/**
 * ÚNICO lugar que muda base, responsável e status de um ativo. Grava o histórico, a auditoria e a fila do Feishu na
 * mesma transação. O UPDATE confere o status lido: duas pessoas com o mesmo ativo, só a primeira consegue.
 */
async function mover(
  tx: Tx,
  user: CurrentUser,
  a: AtivoCompleto,
  tipo: AtivoMovTipo,
  para: { status: AtivoStatus; baseId?: string; responsavelId?: string | null },
  extra: { solicitacaoId: string; nota?: string; /** Status de antes da separação (o que a matriz conhece). */ statusAntes: AtivoStatus },
) {
  const r = await tx.ativo.updateMany({ where: { id: a.id, status: a.status, baseId: a.baseId }, data: para });
  if (r.count !== 1) throw new DomainError(`O ativo ${a.plaqueta} acabou de ser alterado por outra pessoa. Recarregue a página.`);
  const d = await tx.ativo.findUniqueOrThrow({ where: { id: a.id }, include: comTudo });
  await tx.ativoMovimentacao.create({
    data: {
      ativoId: a.id,
      tipo,
      baseAntes: a.base.code,
      baseDepois: d.base.code,
      responsavelAntes: a.responsavel?.name,
      responsavelDepois: d.responsavel?.name,
      solicitacaoId: extra.solicitacaoId,
      nota: extra.nota,
      actorId: user.id,
      actorNome: user.name,
    },
  });
  await audit(
    { actorId: user.id, action: `ativo.${tipo.toLowerCase()}`, entity: "Ativo", entityId: a.id, summary: `${a.plaqueta} (${a.tipo.nome}): ${a.base.code} → ${d.base.code} · ${a.status} → ${d.status}${d.responsavel ? ` · ${d.responsavel.name}` : ""}` },
    tx,
  );
  // Feishu Base da matriz: por enquanto só registra o que mudaria lá (simulação).
  const { campos, pendencias } = simularFeishu(retrato(a, extra.statusAntes), retrato(d, extra.statusAntes));
  if (Object.keys(campos).length) await tx.feishuSyncAtivo.create({ data: { ativoId: a.id, campos, pendencias } });
}

export async function cadastrarAtivo(user: CurrentUser, input: CadastrarAtivoInput) {
  if (!can(user, "ativos.operar")) throw new DomainError("Você não tem permissão para isso.");
  return db.$transaction(async (tx) => {
    const base = await tx.base.findUnique({ where: { id: input.baseId } });
    if (!base?.active || !canAccessBase(user, base)) throw new DomainError("Base não encontrada.");
    const tipo = await tx.ativoTipo.findUnique({ where: { id: input.tipoId } });
    if (!tipo?.active) throw new DomainError("Escolha a descrição do bem.");
    const existe = await tx.ativo.findUnique({ where: { plaqueta: input.plaqueta }, select: { id: true } });
    if (existe) throw new DomainError(`A plaqueta ${input.plaqueta} já está cadastrada.`);
    const a = await tx.ativo.create({ data: input });
    await tx.ativoMovimentacao.create({ data: { ativoId: a.id, tipo: "CADASTRO", baseDepois: base.code, actorId: user.id, actorNome: user.name } });
    await audit({ actorId: user.id, action: "ativo.cadastrar", entity: "Ativo", entityId: a.id, summary: `${a.plaqueta} (${tipo.nome}) cadastrado em ${base.code}` }, tx);
    return a;
  });
}

// ------------------------------------------------------------------ Ativos dentro do pedido de insumos (A1 a A5)
// Chamadas pelo service de solicitações, sempre dentro da transação da etapa.

export async function incluirNoPedido(tx: Tx, solicitacaoId: string, pedidos: { tipoId: string; quantity: number }[]) {
  if (!pedidos.length) return;
  const ids = pedidos.map((p) => p.tipoId);
  const tipos = await tx.ativoTipo.count({ where: { id: { in: ids }, active: true, solicitavel: true } });
  if (tipos !== new Set(ids).size) throw new DomainError("Este ativo não está disponível para pedido.");
  await tx.solicitacaoAtivo.createMany({ data: pedidos.flatMap((p) => Array.from({ length: p.quantity }, () => ({ solicitacaoId, tipoId: p.tipoId }))) });
}

/** Separação: cada peça pedida precisa da plaqueta e da foto. O ativo fica reservado, sem sair da base de origem. */
export async function separarAtivos(tx: Tx, user: CurrentUser, solicitacaoId: string, informados: SepararAtivoInput[]) {
  const linhas = await tx.solicitacaoAtivo.findMany({ where: { solicitacaoId, cancelledAt: null }, include: { tipo: true } });
  for (const l of linhas) {
    const i = informados.find((x) => x.linhaId === l.id);
    if (!i) throw new DomainError(`${l.tipo.nome}: informe a plaqueta e tire a foto dela.`);
    const a = await tx.ativo.findUnique({ where: { plaqueta: i.plaqueta }, include: comTudo });
    if (!a) throw new DomainError(`A plaqueta ${i.plaqueta} não está cadastrada. Cadastre o ativo antes de separar.`);
    const erro = erroParaSeparar(a);
    if (erro) throw new DomainError(erro);
    const outroTipo = a.tipoId !== l.tipoId;
    if (outroTipo && !i.confirmaTipo) throw new DomainError(`A plaqueta ${a.plaqueta} é de ${a.tipo.nome}, mas o pedido é de ${l.tipo.nome}. Confira ou marque que vai enviar mesmo assim.`);
    const foto = await tx.ativoFoto.updateMany({ where: { id: i.fotoId, ativoId: null, createdById: user.id }, data: { ativoId: a.id, solicitacaoId } });
    if (foto.count !== 1) throw new DomainError(`${l.tipo.nome}: tire a foto da plaqueta de novo.`);
    await tx.solicitacaoAtivo.update({ where: { id: l.id }, data: { ativoId: a.id, statusAntes: a.status, baseAntesId: a.baseId, responsavelAntesId: a.responsavelId } });
    await mover(tx, user, a, "SEPARACAO", { status: "RESERVADO" }, { solicitacaoId, statusAntes: a.status, nota: outroTipo ? `Pedido era de ${l.tipo.nome}.` : undefined });
  }
}

const linhasComAtivo = (tx: Tx, solicitacaoId: string) =>
  tx.solicitacaoAtivo.findMany({ where: { solicitacaoId, cancelledAt: null, ativoId: { not: null } }, include: { ativo: { include: comTudo } } });

/** Envio pela expedição: o ativo passa para a base e para o nome de quem pediu. */
export async function enviarAtivos(tx: Tx, user: CurrentUser, s: { id: string; baseId: string; createdById: string }) {
  for (const l of await linhasComAtivo(tx, s.id)) {
    if (l.ativo!.status !== "RESERVADO") throw new DomainError(`O ativo ${l.ativo!.plaqueta} não está mais reservado para este pedido.`);
    await mover(tx, user, l.ativo!, "ENVIO", { status: "EM_TRANSITO", baseId: s.baseId, responsavelId: s.createdById }, { solicitacaoId: s.id, statusAntes: l.statusAntes! });
  }
}

export async function receberAtivos(tx: Tx, user: CurrentUser, solicitacaoId: string) {
  for (const l of await linhasComAtivo(tx, solicitacaoId)) if (l.ativo!.status === "EM_TRANSITO") await mover(tx, user, l.ativo!, "RECEBIMENTO", { status: "EM_OPERACAO" }, { solicitacaoId, statusAntes: l.statusAntes! });
}

/** "Voltar etapa" (S25): devolve os ativos ao ponto da etapa escolhida. `de` e `para` são posições em ETAPAS. */
export async function estornarAtivos(tx: Tx, user: CurrentUser, s: { id: string; baseId: string }, de: number, para: number, nota: string) {
  for (const l of await linhasComAtivo(tx, s.id)) {
    const a = l.ativo!;
    const esperado: AtivoStatus = de >= 5 ? "EM_OPERACAO" : de === 4 ? "EM_TRANSITO" : "RESERVADO";
    if (a.status !== esperado || (de >= 4 && a.baseId !== s.baseId)) throw new DomainError(`O ativo ${a.plaqueta} já foi movimentado depois deste pedido. Não dá para voltar a etapa.`);
    const extra = { solicitacaoId: s.id, nota, statusAntes: l.statusAntes! };
    const origem = { baseId: l.baseAntesId!, responsavelId: l.responsavelAntesId };
    if (para < 3) {
      await mover(tx, user, a, "ESTORNO", { status: l.statusAntes!, ...origem }, extra);
      await tx.solicitacaoAtivo.update({ where: { id: l.id }, data: { ativoId: null, statusAntes: null, baseAntesId: null, responsavelAntesId: null } });
    } else if (de >= 4 && para === 3) await mover(tx, user, a, "ESTORNO", { status: "RESERVADO", ...origem }, extra);
    else if (de >= 5 && para === 4) await mover(tx, user, a, "ESTORNO", { status: "EM_TRANSITO" }, extra);
  }
}


import "server-only";
import type { AtivoMovTipo, AtivoStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { apagarArquivos } from "@/lib/arquivos";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can, canAccessBase } from "@/lib/permissions/check";
import { erroParaSeparar, simularFeishu, type StatusMatriz } from "./rules";
import type { CadastrarAtivoInput, EditarAtivoInput, ImportarAtivosInput, SepararAtivoInput } from "./schemas";
import { tirarFotos } from "./tirar-fotos";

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
  extra: { solicitacaoId?: string; nota?: string; /** Status de antes da separação (o que a matriz conhece). */ statusAntes: AtivoStatus },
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

export async function cadastrarAtivo(user: CurrentUser, { pendenciaId, fotoPlaqueta, fotoAtivo, ...input }: CadastrarAtivoInput) {
  if (!can(user, "ativos.operar")) throw new DomainError("Você não tem permissão para isso.");
  // Fotos da plaqueta e do ativo são obrigatórias (pedido do Diogo, 2026-12-18). Item da planilha já tem as dele.
  if (!pendenciaId && !fotoPlaqueta) throw new DomainError("Tire a foto da plaqueta.");
  if (!pendenciaId && !fotoAtivo) throw new DomainError("Tire a foto do ativo.");
  return db.$transaction(async (tx) => {
    const base = await tx.base.findUnique({ where: { id: input.baseId } });
    if (!base?.active || !canAccessBase(user, base)) throw new DomainError("Base não encontrada.");
    const tipo = await tx.ativoTipo.findUnique({ where: { id: input.tipoId } });
    if (!tipo?.active) throw new DomainError("Escolha a descrição do bem.");
    const existe = await tx.ativo.findUnique({ where: { plaqueta: input.plaqueta }, select: { id: true } });
    if (existe) throw new DomainError(`A plaqueta ${input.plaqueta} já está cadastrada.`);
    // Item da planilha já está em uso na base; cadastro comum entra em estoque.
    const a = await tx.ativo.create({ data: { ...input, ...(pendenciaId && base.type !== "ALMOXARIFADO" && { status: "EM_OPERACAO" as const }) } });
    await tx.ativoMovimentacao.create({ data: { ativoId: a.id, tipo: "CADASTRO", baseDepois: base.code, actorId: user.id, actorNome: user.name } });
    const fotos = [fotoPlaqueta, fotoAtivo].filter((x): x is string => !!x);
    if (fotos.length) {
      // Só fotos desta pessoa que ainda não estão em outro ativo.
      const ligadas = await tx.ativoFoto.updateMany({ where: { id: { in: fotos }, createdById: user.id, ativoId: null, pendenciaId: null }, data: { ativoId: a.id } });
      if (ligadas.count !== fotos.length) throw new DomainError("Tire as fotos de novo.");
    }
    if (pendenciaId) {
      // Veio de "Sem plaqueta": leva as fotos da planilha e tira da lista.
      const p = await tx.ativoPendencia.findUnique({ where: { id: pendenciaId }, include: { base: true } });
      if (!p || !canAccessBase(user, p.base)) throw new DomainError("Esta pendência não existe mais.");
      await tx.ativoFoto.updateMany({ where: { pendenciaId }, data: { ativoId: a.id, pendenciaId: null } });
      await tx.ativoPendencia.delete({ where: { id: pendenciaId } });
    }
    await audit({ actorId: user.id, action: "ativo.cadastrar", entity: "Ativo", entityId: a.id, summary: `${a.plaqueta} (${tipo.nome}) cadastrado em ${base.code}` }, tx);
    return a;
  });
}

/**
 * A9: corrige ou completa os dados da ficha. Plaqueta, descrição, base, responsável e status não mudam aqui. Grava no
 * histórico só o que mudou.
 */
export async function editarAtivo(user: CurrentUser, { id, fotoPlaqueta, fotoAtivo, ...input }: EditarAtivoInput) {
  if (!can(user, "ativos.operar")) throw new DomainError("Você não tem permissão para isso.");
  await db.$transaction(async (tx) => {
    // Trava a linha: a separação ou o envio não mudam o ativo no meio da conferência.
    await tx.$queryRaw`SELECT id FROM "Ativo" WHERE id = ${id} FOR UPDATE`;
    const a = await tx.ativo.findUnique({ where: { id }, include: { base: true } });
    if (!a || !canAccessBase(user, a.base)) throw new DomainError("Ativo não encontrado.");
    const campos = (Object.keys(input) as (keyof typeof input)[]).filter((c) => (input[c] ?? null) !== (a[c] ?? null));
    // Fotos novas (A10): só desta pessoa, ainda soltas ou já deste ativo (salvar de novo a mesma tela não dá erro).
    const fotos = [fotoPlaqueta, fotoAtivo].filter((x): x is string => !!x);
    if (fotos.length) {
      const ok = await tx.ativoFoto.count({ where: { id: { in: fotos }, createdById: user.id, OR: [{ ativoId: null, pendenciaId: null }, { ativoId: id }] } });
      if (ok !== fotos.length) throw new DomainError("Tire as fotos de novo.");
      const novas = await tx.ativoFoto.updateMany({ where: { id: { in: fotos }, ativoId: null }, data: { ativoId: id } });
      if (novas.count) await audit({ actorId: user.id, action: "ativo.foto", entity: "Ativo", entityId: id, summary: `${a.plaqueta}: ${novas.count} foto(s) nova(s)` }, tx);
    }
    if (!campos.length) return;
    if (campos.includes("estado") && (input.estado === "EM_MANUTENCAO" || input.estado === "SUCATA") && (a.status === "RESERVADO" || a.status === "EM_TRANSITO"))
      throw new DomainError(`O ativo ${a.plaqueta} está em um pedido: não dá para marcar como manutenção ou sucata agora.`);
    await tx.ativo.update({ where: { id }, data: Object.fromEntries(campos.map((c) => [c, input[c] ?? null])) });
    const nota = campos.map((c) => `${CAMPO_EDITAVEL[c]}: ${a[c] || "—"} → ${input[c] || "—"}`).join(" · ");
    await tx.ativoMovimentacao.create({ data: { ativoId: id, tipo: "EDICAO", baseAntes: a.base.code, baseDepois: a.base.code, actorId: user.id, actorNome: user.name, nota: nota.slice(0, 500), ...(await responsavelAgora(tx, a.responsavelId)) } });
    await audit({ actorId: user.id, action: "ativo.editar", entity: "Ativo", entityId: id, summary: `${a.plaqueta}: ${nota}`.slice(0, 500) }, tx);
  });
}

const CAMPO_EDITAVEL: Record<keyof Omit<EditarAtivoInput, "id" | "fotoPlaqueta" | "fotoAtivo">, string> = { estado: "Estado", local: "Local", marca: "Marca", modelo: "Modelo", serie: "Nº de série", imei: "IMEI", notaFiscal: "NF", observacao: "Observação" };

/** Mesmo responsável antes e depois: o histórico não mostra troca. */
async function responsavelAgora(tx: Tx, id: string | null) {
  const nome = id ? (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name : undefined;
  return { responsavelAntes: nome, responsavelDepois: nome };
}

// ------------------------------------------------------------------ Importação da planilha de inventário (A6)

export type ResultadoImportacao = { plaqueta: string; id?: string; resultado: "novo" | "atualizado" | "mudou" | "igual" | "erro"; erro?: string };

/** Uma linha da planilha. Cada uma na sua transação: um erro não derruba as outras. */
async function importarUm(user: CurrentUser, base: { id: string; code: string; type: string }, i: ImportarAtivosInput["itens"][number], arquivo: string): Promise<ResultadoImportacao> {
  return db.$transaction(async (tx) => {
    const status: AtivoStatus = base.type === "ALMOXARIFADO" ? "ESTOQUE" : "EM_OPERACAO";
    let a = await tx.ativo.findUnique({ where: { plaqueta: i.plaqueta }, include: comTudo });
    const fotos = (ativoId: string) => tx.ativoFoto.updateMany({ where: { id: { in: i.fotoIds }, ativoId: null, pendenciaId: null, createdById: user.id }, data: { ativoId } });
    if (!a) {
      const tipo = await tx.ativoTipo.findUnique({ where: { id: i.tipoId } });
      if (!tipo?.active) throw new DomainError("Escolha a descrição do bem.");
      const novo = await tx.ativo.create({
        data: { plaqueta: i.plaqueta, tipoId: i.tipoId, baseId: base.id, status, estado: i.estado ?? "BOM", serie: i.serie, local: i.local, observacao: i.observacao },
      });
      await tx.ativoMovimentacao.create({ data: { ativoId: novo.id, tipo: "CADASTRO", baseDepois: base.code, actorId: user.id, actorNome: user.name, nota: `Planilha: ${arquivo}` } });
      await audit({ actorId: user.id, action: "ativo.importar", entity: "Ativo", entityId: novo.id, summary: `${novo.plaqueta} (${tipo.nome}) cadastrado em ${base.code} pela planilha ${arquivo}` }, tx);
      await fotos(novo.id);
      return { plaqueta: i.plaqueta, id: novo.id, resultado: "novo" };
    }

    let mudou = false;
    if (a.baseId !== base.id) {
      // Planilha antiga não pode desfazer uma transferência: só muda se a pessoa marcou, vendo onde o ativo está.
      if (!i.mudarBase) throw new DomainError(`O ativo ${a.plaqueta} está em ${a.base.code}. Marque "Mudar para esta base" para trazer.`);
      if (!canAccessBase(user, a.base)) throw new DomainError(`O ativo ${a.plaqueta} está em ${a.base.code}, fora do seu alcance.`);
      if (a.status === "BAIXA" || a.status === "RESERVADO" || a.status === "EM_TRANSITO") throw new DomainError(`O ativo ${a.plaqueta} está em um pedido ou em baixa: não dá para mudar a base pela planilha.`);
      await mover(tx, user, a, "INVENTARIO", { status, baseId: base.id, responsavelId: null }, { statusAntes: a.status, nota: `Planilha: ${arquivo}` });
      a = await tx.ativo.findUniqueOrThrow({ where: { id: a.id }, include: comTudo });
      mudou = true;
    }
    // Só o que veio preenchido e diferente. Célula vazia nunca apaga o que já está no sistema.
    const de = a;
    const dados = Object.fromEntries((["serie", "local", "estado", "observacao"] as const).filter((c) => i[c] && i[c] !== de[c]).map((c) => [c, i[c]]));
    if (Object.keys(dados).length) {
      await tx.ativo.update({ where: { id: a.id }, data: dados });
      const nota = Object.keys(dados).map((c) => `${c}: ${de[c as "serie"] ?? "—"} → ${dados[c]}`).join(" · ");
      if (!mudou) await tx.ativoMovimentacao.create({ data: { ativoId: a.id, tipo: "INVENTARIO", baseAntes: a.base.code, baseDepois: a.base.code, actorId: user.id, actorNome: user.name, nota: `${nota} (planilha: ${arquivo})`.slice(0, 500) } });
      await audit({ actorId: user.id, action: "ativo.importar", entity: "Ativo", entityId: a.id, summary: `${a.plaqueta}: ${nota}`.slice(0, 500) }, tx);
    }
    if (!(await tx.ativoFoto.count({ where: { ativoId: a.id } }))) await fotos(a.id);
    return { plaqueta: i.plaqueta, id: a.id, resultado: mudou ? "mudou" : Object.keys(dados).length ? "atualizado" : "igual" };
  });
}

export async function importarAtivos(user: CurrentUser, input: ImportarAtivosInput) {
  if (!can(user, "ativos.operar")) throw new DomainError("Você não tem permissão para isso.");
  const base = await db.base.findUnique({ where: { id: input.baseId } });
  if (!base?.active || base.type === "FRANQUIA" || !canAccessBase(user, base)) throw new DomainError("Base não encontrada.");
  const resultados: ResultadoImportacao[] = [];
  for (const i of input.itens) {
    try {
      resultados.push(await importarUm(user, base, i, input.arquivo));
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      resultados.push({ plaqueta: i.plaqueta, resultado: "erro", erro: e.message });
    }
  }
  if (input.pendencias) {
    // Subiu a mesma planilha de novo: a lista dela é refeita, sem repetir.
    const antigas = (await db.ativoPendencia.findMany({ where: { baseId: base.id, arquivo: input.arquivo }, select: { id: true } })).map((p) => p.id);
    const arquivos = await db.$transaction(async (tx) => {
      const semDono = await tirarFotos(tx, { pendenciaId: { in: antigas } });
      await tx.ativoPendencia.deleteMany({ where: { id: { in: antigas } } });
      for (const { fotoIds, ...p } of input.pendencias!) {
        const { id } = await tx.ativoPendencia.create({ data: { ...p, baseId: base.id, arquivo: input.arquivo, responsavel: input.responsavel ?? null, createdById: user.id } });
        if (fotoIds.length) await tx.ativoFoto.updateMany({ where: { id: { in: fotoIds }, ativoId: null, pendenciaId: null, createdById: user.id }, data: { pendenciaId: id } });
      }
      await audit({ actorId: user.id, action: "ativo.importarPendencias", entity: "Base", entityId: base.id, summary: `${base.code}: ${input.pendencias!.length} item(ns) pendente(s) da planilha ${input.arquivo}` }, tx);
      return semDono;
      // Planilha grande (até 2000 pendências): cabe no tempo da página (maxDuration 120).
    }, { timeout: 100_000 });
    await apagarArquivos(arquivos);
  }
  return resultados;
}

export async function descartarPendencia(user: CurrentUser, id: string) {
  if (!can(user, "ativos.operar")) throw new DomainError("Você não tem permissão para isso.");
  const p = await db.ativoPendencia.findUnique({ where: { id }, include: { base: true } });
  if (!p || !canAccessBase(user, p.base)) throw new DomainError("Esta pendência não existe mais.");
  const arquivos = await db.$transaction(async (tx) => {
    const semDono = await tirarFotos(tx, { pendenciaId: { in: [id] } });
    await tx.ativoPendencia.delete({ where: { id } });
    return semDono;
  });
  await apagarArquivos(arquivos);
  await audit({ actorId: user.id, action: "ativo.descartarPendencia", entity: "Base", entityId: p.baseId, summary: `${p.base.code}: descartou "${p.nome}" (linha ${p.linha} de ${p.arquivo})` });
}

/** Tipos de histórico de quem nunca passou por pedido. Passou por pedido: o histórico do envio precisa ficar. */
export const SO_CADASTRO = ["CADASTRO", "INVENTARIO", "EDICAO"] as const;

/** A8: apaga de vez um ativo cadastrado por engano, com as fotos e o histórico dele. Fica a linha na auditoria. */
export async function apagarAtivo(user: CurrentUser, id: string) {
  if (!can(user, "ativos.excluir")) throw new DomainError("Você não tem permissão para isso.");
  const { arquivos, a } = await db.$transaction(async (tx) => {
    const a = await tx.ativo.findUnique({ where: { id }, include: { base: true, tipo: true } });
    if (!a || !canAccessBase(user, a.base)) throw new DomainError("Ativo não encontrado.");
    const pedido = await tx.ativoMovimentacao.count({ where: { ativoId: id, tipo: { notIn: [...SO_CADASTRO] } } });
    const linhas = await tx.solicitacaoAtivo.count({ where: { ativoId: id } });
    if (pedido || linhas) throw new DomainError("Este ativo já passou por um pedido: o histórico precisa ficar e ele não pode ser apagado.");
    const arquivos = await tirarFotos(tx, { ativoId: id });
    await tx.feishuSyncAtivo.deleteMany({ where: { ativoId: id } });
    await tx.ativoMovimentacao.deleteMany({ where: { ativoId: id } });
    await tx.ativo.delete({ where: { id } });
    await audit({ actorId: user.id, action: "ativo.apagar", entity: "Ativo", entityId: id, summary: `Apagou o ativo ${a.plaqueta} (${a.tipo.nome}) de ${a.base.code}` }, tx);
    return { arquivos, a };
  });
  await apagarArquivos(arquivos);
  return a.plaqueta;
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


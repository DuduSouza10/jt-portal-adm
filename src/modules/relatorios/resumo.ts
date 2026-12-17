import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { baseScopeWhere, can, type Actor } from "@/lib/permissions/check";
import { getSlaSettings } from "@/lib/settings";
import { RECLAMACOES_DESDE, resumoReclamacoes } from "@/modules/reclamacoes/rules";
import { almoxarifadosWhere } from "@/modules/estoque/queries";
import { lastMonths, monthKeyOf, monthRange } from "./sla";
import { resumoAtivos } from "./resumo-ativos";
import { consumoForaDoPadrao, ideias } from "./resumo-ideias";
import { pontosDeAtencao, resumoConsumo, resumoEstoque, resumoPedidos, type ItemConsumo } from "./resumo-rules";

const SAIU = ["SEPARADA", "ENVIADA", "RECEBIDA"] as const;
const DIA = 86_400_000;

/** Ativos do mês: quantos em cada base, o que foi enviado e o que ainda está sem plaqueta. */
async function ativosDoMes(daBase: Prisma.BaseWhereInput, { start, end, anterior }: { start: Date; end: Date; anterior: Date }) {
  const bases = await db.base.findMany({ where: daBase, select: { code: true, type: true } });
  const codes = bases.map((b) => b.code);
  const enviados = (gte: Date, lt: Date) => ({ cancelledAt: null, ativoId: { not: null }, solicitacao: { base: daBase, shippedAt: { gte, lt } } }) satisfies Prisma.SolicitacaoAtivoWhereInput;
  const [ativos, trocas, linhas, enviadosAntes, pendencias] = await Promise.all([
    db.ativo.findMany({
      // Também o que já saiu destas bases depois do fim do mês: naquele dia ainda estava nelas.
      where: { status: { not: "BAIXA" }, createdAt: { lt: end }, OR: [{ base: daBase }, { movimentacoes: { some: { createdAt: { gte: end }, baseAntes: { in: codes } } } }] },
      select: { id: true, createdAt: true, tipo: { select: { nome: true } }, base: { select: { code: true } } },
    }),
    db.ativoMovimentacao.findMany({
      where: { createdAt: { gte: start }, tipo: { in: ["ENVIO", "ESTORNO", "INVENTARIO"] }, OR: [{ baseAntes: { in: codes } }, { baseDepois: { in: codes } }] },
      orderBy: { createdAt: "asc" },
      select: { ativoId: true, tipo: true, baseAntes: true, baseDepois: true, createdAt: true },
    }),
    db.solicitacaoAtivo.findMany({ where: enviados(start, end), select: { baseAntesId: true, tipo: { select: { nome: true } }, solicitacao: { select: { base: { select: { code: true } } } } } }),
    db.solicitacaoAtivo.count({ where: enviados(anterior, start) }),
    db.ativoPendencia.findMany({ where: { base: daBase }, select: { motivo: true, base: { select: { code: true } } } }),
  ]);
  const origens = await db.base.findMany({ where: { id: { in: [...new Set(linhas.flatMap((l) => l.baseAntesId ?? []))] } }, select: { id: true, code: true } });
  const origem = new Map(origens.map((b) => [b.id, b.code]));
  return resumoAtivos({
    bases: bases.map((b) => ({ code: b.code, almoxarifado: b.type === "ALMOXARIFADO" })),
    ativos: ativos.map((a) => ({ id: a.id, tipo: a.tipo.nome, base: a.base.code, novoNoMes: a.createdAt >= start })),
    trocasDepois: trocas.filter((m) => m.createdAt >= end),
    envios: linhas.map((l) => ({ tipo: l.tipo.nome, de: origem.get(l.baseAntesId ?? "") ?? null, para: l.solicitacao.base.code })),
    enviadosAntes,
    inventario: trocas.filter((m) => m.createdAt < end && m.tipo === "INVENTARIO" && m.baseAntes && m.baseAntes !== m.baseDepois).length,
    pendencias: pendencias.map((p) => ({ motivo: p.motivo, base: p.base.code })),
  });
}

/** S29: tudo o que o resumo mensal mostra, do mês e da regional escolhidos, dentro do alcance de quem vê. */
export async function resumoMensal(actor: Actor, { mes, regionalId, now = new Date() }: { mes?: string; regionalId?: string; now?: Date }) {
  const { start, end, key } = monthRange(mes, now);
  const meses = lastMonths(key, 6);
  const anterior = monthRange(meses[4], now);
  const inicio6 = monthRange(meses[0], now).start;
  const atual = key === monthKeyOf(now);
  const verValores = can(actor, "produtos.precos");
  const escopo = baseScopeWhere(actor);
  const daBase = { AND: [...(escopo ? [escopo] : []), ...(regionalId ? [{ regionalId }] : [])] };

  // Reclamação de quem não tem base (equipe) só entra no resumo geral de quem vê tudo.
  const reclamacaoDe = escopo || regionalId ? { base: daBase } : {};

  const [cfg, pedidos, itens, saldos, bases, fila, aConfirmar, entregas, usuarios, basesSemUso, ativos, reclamacoes, reclamacoesAntes] = await Promise.all([
    getSlaSettings(),
    db.solicitacao.findMany({
      where: { base: daBase, createdAt: { gte: anterior.start, lt: end } },
      select: {
        id: true, number: true, status: true, priority: true, createdAt: true, approvedAt: true, separatedAt: true, shippedAt: true, receivedAt: true,
        base: { select: { id: true, code: true, name: true, type: true } },
        almoxarifado: { select: { id: true, code: true, name: true } },
      },
    }),
    db.solicitacaoItem.findMany({
      where: { cancelledAt: null, separated: { gt: 0 }, solicitacao: { base: daBase, status: { in: [...SAIU] }, separatedAt: { gte: inicio6, lt: end } } },
      select: {
        produtoId: true, requested: true, separated: true, unitCost: true,
        produto: { select: { code: true, name: true, unit: true } },
        solicitacao: { select: { separatedAt: true, almoxarifadoId: true, peopleCount: true, base: { select: { code: true, type: true } } } },
      },
    }),
    db.stockBalance.findMany({
      where: { base: { AND: [almoxarifadosWhere(actor), ...(regionalId ? [{ regionalId }] : [])] }, OR: [{ quantity: { gt: 0 } }, { reserved: { gt: 0 } }] },
      select: { quantity: true, reserved: true, avgCost: true, base: { select: { code: true } }, produto: { select: { code: true, name: true, unit: true } } },
    }),
    db.base.count({ where: { ...daBase, active: true, type: { not: "ALMOXARIFADO" } } }),
    db.solicitacao.findMany({ where: { base: daBase, status: "SEPARADA" }, select: { number: true, separatedAt: true, base: { select: { code: true } } }, orderBy: { separatedAt: "asc" } }),
    db.solicitacao.count({ where: { base: daBase, status: "ENVIADA" } }),
    db.solicitacao.findMany({ where: { base: daBase, shippedAt: { gte: start, lt: end } }, select: { createdAt: true, shippedAt: true, receivedAt: true } }),
    db.user.count({ where: { active: true, bases: { some: { base: daBase } } } }),
    // As bases pedem em ciclos de meses: não pedir NESTE mês é normal; seis meses sem nenhum pedido, não.
    db.base.count({ where: { ...daBase, active: true, type: "BASE", solicitacoes: { none: { createdAt: { gte: inicio6, lt: end } } } } }),
    can(actor, "ativos.ver") ? ativosDoMes(daBase, { start, end, anterior: anterior.start }) : null,
    db.reclamacao.findMany({ where: { ...reclamacaoDe, createdAt: { gte: start, lt: end } }, select: { nota: true, assunto: true, status: true, base: { select: { code: true } } } }),
    db.reclamacao.count({ where: { ...reclamacaoDe, createdAt: { gte: anterior.start, lt: start } } }),
  ]);
  // Mês de antes do cadastro dos ativos: as pendências de hoje não dizem nada sobre ele.
  const comAtivos = ativos && (ativos.total || ativos.enviados || (atual && ativos.temDados)) ? ativos : null;

  // Custo do envio; sem envio ainda, o custo médio atual do almoxarifado que separou.
  const pares = [...new Set(itens.filter((i) => i.unitCost == null).map((i) => i.solicitacao.almoxarifadoId).filter((x): x is string => !!x))];
  const custos = pares.length ? await db.stockBalance.findMany({ where: { baseId: { in: pares } }, select: { baseId: true, produtoId: true, avgCost: true } }) : [];
  const custoAtual = new Map(custos.map((c) => [`${c.baseId}|${c.produtoId}`, Number(c.avgCost)]));
  const consumoItens: ItemConsumo[] = itens.map((i) => {
    const medio = custoAtual.get(`${i.solicitacao.almoxarifadoId}|${i.produtoId}`) ?? 0;
    return {
      base: i.solicitacao.base.code,
      franquia: i.solicitacao.base.type === "FRANQUIA",
      pessoas: i.solicitacao.peopleCount,
      produto: i.produto,
      pedido: i.requested,
      separado: i.separated ?? 0,
      custo: i.unitCost != null ? Number(i.unitCost) : medio > 0 ? medio : null,
      separadoEm: i.solicitacao.separatedAt!,
    };
  });

  const sla = pedidos.map((p) => ({ ...p, franquia: p.base.type === "FRANQUIA" }));
  const doMes = resumoPedidos(sla.filter((p) => p.createdAt >= start), key, now, cfg.businessHours, cfg.targets);
  const antes = resumoPedidos(sla.filter((p) => p.createdAt < start), anterior.key, now, cfg.businessHours, cfg.targets);
  const consumo = resumoConsumo(consumoItens, key, meses);
  const estoque = resumoEstoque(saldos.map((s) => ({ almox: s.base.code, produto: s.produto, fisico: s.quantity, reservado: s.reserved, custo: Number(s.avgCost) })));
  const excessos = consumoForaDoPadrao(consumoItens, key);
  const dias = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length / DIA : null);
  const filaResumo = {
    n: fila.length,
    diasMaisAntigo: fila[0]?.separatedAt ? Math.floor((now.getTime() - fila[0].separatedAt.getTime()) / DIA) : 0,
    antigos: fila.slice(0, 6).map((f) => ({ number: f.number, base: f.base.code, dias: f.separatedAt ? Math.floor((now.getTime() - f.separatedAt.getTime()) / DIA) : 0 })),
  };
  return {
    key,
    atual,
    mesAnterior: anterior.key,
    verValores,
    usuarios,
    basesAtivas: bases,
    pedidos: doMes,
    antes,
    consumo,
    estoque,
    excessos,
    ativos: comAtivos,
    reclamacoes: key >= RECLAMACOES_DESDE ? resumoReclamacoes(reclamacoes.map((x) => ({ ...x, base: x.base?.code ?? null })), reclamacoesAntes) : null,
    ideias: ideias({
      excessos,
      consumo,
      verValores,
      pedidos: doMes,
      emFalta: atual ? estoque.emFalta : [],
      fila: atual ? fila.length : 0,
      aConfirmar: atual ? aConfirmar : 0,
      basesSemUso,
      semPlaqueta: comAtivos?.basesSemPlaqueta,
    }),
    fila: filaResumo,
    aConfirmar,
    entregas: {
      enviados: entregas.length,
      confirmados: entregas.filter((e) => e.receivedAt).length,
      diasAteEnvio: dias(entregas.map((e) => e.shippedAt!.getTime() - e.createdAt.getTime())),
      diasAteReceber: dias(entregas.filter((e) => e.receivedAt).map((e) => e.receivedAt!.getTime() - e.shippedAt!.getTime())),
    },
    // Fila, confirmações e falta de estoque são a foto de AGORA: num mês fechado elas não dizem respeito a ele.
    pontos: pontosDeAtencao({
      fila: atual ? filaResumo : { n: 0, diasMaisAntigo: 0 },
      aConfirmar: atual ? aConfirmar : 0,
      pedidos: doMes,
      consumo: verValores ? consumo : null,
      estoque: atual ? estoque : { ...estoque, emFalta: [] },
      foraDoPadrao: new Set(excessos.map((e) => e.base)).size,
      basesSemUso,
      semPlaqueta: comAtivos?.semPlaqueta,
    }),
  };
}
export type ResumoMensal = Awaited<ReturnType<typeof resumoMensal>>;

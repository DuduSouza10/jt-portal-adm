import "server-only";
import { db } from "@/lib/db";
import { baseScopeWhere, can, type Actor } from "@/lib/permissions/check";
import { getSlaSettings } from "@/lib/settings";
import { almoxarifadosWhere } from "@/modules/estoque/queries";
import { lastMonths, monthKeyOf, monthRange } from "./sla";
import { consumoForaDoPadrao, ideias } from "./resumo-ideias";
import { pontosDeAtencao, resumoConsumo, resumoEstoque, resumoPedidos, type ItemConsumo } from "./resumo-rules";

const SAIU = ["SEPARADA", "ENVIADA", "RECEBIDA"] as const;
const DIA = 86_400_000;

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

  const [cfg, pedidos, itens, saldos, bases, fila, aConfirmar, entregas, usuarios, basesSemUso] = await Promise.all([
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
  ]);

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
    ideias: ideias({
      excessos,
      consumo,
      verValores,
      pedidos: doMes,
      emFalta: atual ? estoque.emFalta : [],
      fila: atual ? fila.length : 0,
      aConfirmar: atual ? aConfirmar : 0,
      basesSemUso,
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
    }),
  };
}
export type ResumoMensal = Awaited<ReturnType<typeof resumoMensal>>;

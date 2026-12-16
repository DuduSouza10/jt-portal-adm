import type { SolicitacaoStatus } from "@/generated/prisma/enums";

/**
 * Regras de pedido trazidas do portal do Eduardo (jt-portal-insumos) — PURAS, testadas em limites.test.ts.
 *
 * S1. Ciclo (padrão 1 mês): na base (tipo BASE), ao pedir, ela fica sem poder abrir pedido novo até o fim do
 *     ciclo; quando o pedido é ENVIADO, o ciclo passa a contar do envio. O ciclo cai se o pedido de origem for
 *     recusado ou cancelado. Na franquia vale o S20 (duas vagas: insumos e lacres).
 * S2. A base informa o número de pessoas em cada pedido (obrigatório). Não limita quantidade: é informativo.
 * S3. Limite por produto: limite para base e para franquia, num período (padrão 60 dias). Soma o que a
 *     base pediu no período (pedidos que não foram recusados/cancelados). Atingiu o limite: o produto fica
 *     bloqueado para a base até o fim do período. Recusar/cancelar o pedido desfaz o bloqueio.
 * Quem aprova (solicitacoes.aprovar) não entra nas regras, como o admin no sistema do Eduardo.
 */

export const CYCLE_MONTHS = 1;
export const DEFAULT_LIMIT_DAYS = 60;
export const MAX_PEOPLE = 99_999;

/** Pedidos que contam para o limite e mantêm ciclo/bloqueio de pé. */
export const COUNTED: SolicitacaoStatus[] = ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA", "RECEBIDA"];

/** Soma meses de calendário (31/jan + 1 mês = 28 ou 29/fev). */
export function addMonths(d: Date, months: number) {
  const r = new Date(d);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + months);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

type Hold = { blockedUntil: Date; revokedAt: Date | null; sourceStatus: SolicitacaoStatus | null };

/** Ciclo ou bloqueio está valendo agora? */
export function holdActive(h: Hold | null | undefined, now: Date) {
  if (!h || h.revokedAt || h.blockedUntil <= now) return false;
  return h.sourceStatus === null || COUNTED.includes(h.sourceStatus);
}

export function limitFor(p: { limitBase: number | null; limitFranquia: number | null }, baseType: "BASE" | "FRANQUIA" | "ALMOXARIFADO") {
  if (baseType === "BASE") return p.limitBase;
  if (baseType === "FRANQUIA") return p.limitFranquia;
  return null;
}

/** Erro do limite do produto (mensagens iguais às do sistema do Eduardo) ou null. */
export function limitError(name: string, unit: string, limit: number | null, used: number, requested: number) {
  if (limit == null || limit <= 0) return null;
  if (requested > limit) return `Limite de insumos excedido para ${name}. Limite permitido: ${limit} ${unit}.`;
  if (used >= limit) return `Você já atingiu o limite de ${limit} ${unit} para ${name}.`;
  if (used + requested > limit) return `Limite de insumos excedido para ${name}. Restam ${limit - used} ${unit} no período de bloqueio.`;
  return null;
}

/** Início do período que conta para o limite: N dias atrás, ou a liberação manual do bloqueio, se for mais recente. */
export function periodStart(now: Date, days: number, revokedAt: Date | null | undefined) {
  const start = new Date(now.getTime() - Math.max(1, days) * 86_400_000);
  return revokedAt && revokedAt > start ? revokedAt : start;
}

/**
 * S20: ciclo da franquia, com duas vagas por ciclo: um pedido de insumos (sem lacre) e um de lacres. A franquia só
 * fica bloqueada depois dos dois. `insumosId`/`lacresId` guardam o pedido de cada vaga.
 */
export type CicloFranquia = { insumosId: string | null; lacresId: string | null; blockedUntil: Date; revokedAt: Date | null };

/** O ciclo acabou (ou foi liberado)? Aí as vagas voltam a ficar livres. Ciclo só vence depois das duas vagas feitas. */
export function cicloFranquiaAcabou(c: CicloFranquia | null | undefined, now: Date) {
  // S24: o ciclo fecha com o pedido de lacres (franquia não pede mais insumos).
  return !c || !!c.revokedAt || (!!c.lacresId && c.blockedUntil <= now);
}

/** Vagas usadas agora (pedido ainda vale: não foi recusado nem cancelado) e se a franquia está bloqueada. */
export function estadoCicloFranquia(c: CicloFranquia | null | undefined, vivo: { insumos: boolean; lacres: boolean }, now: Date) {
  if (!c || cicloFranquiaAcabou(c, now)) return { insumos: false, lacres: false, bloqueada: false };
  // S24: a franquia só pede lacres; o ciclo bloqueia depois do pedido de lacres.
  return { insumos: vivo.insumos, lacres: vivo.lacres, bloqueada: vivo.lacres && c.blockedUntil > now };
}

/**
 * S22: as bases (tipo BASE) só abrem pedido às segundas e terças-feiras; a franquia pede todos os dias.
 * O dia vale no fuso de Brasília (0 = domingo ... 6 = sábado).
 */
export const DIAS_PEDIDO_BASE = [1, 2];
export const FUSO_PEDIDOS = "America/Sao_Paulo";

export function diaDaSemana(now: Date, fuso = FUSO_PEDIDOS) {
  const nome = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: fuso }).format(now);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
}

/** S23: o dia de hoje (AAAA-MM-DD) no horário de Brasília: a chave da liberação de urgência. */
export function diaDeHoje(now: Date, fuso = FUSO_PEDIDOS) {
  return now.toLocaleDateString("en-CA", { timeZone: fuso });
}

export function baseNoDiaDePedir(now: Date) {
  return DIAS_PEDIDO_BASE.includes(diaDaSemana(now));
}

/**
 * S31 (pedido do Diogo, 2026-12-15): nestas regionais a base escolhe para quantas semanas são os insumos, no lugar do
 * ciclo em meses. Mais do que isso, só falando com o administrador.
 */
export const REGIONAIS_PRAZO_SEMANAS = ["SPN"];
export const PRAZOS_SEMANAS = [1, 2] as const;

export const escolhePrazo = (baseType: string, regionalCode: string | null | undefined) => baseType === "BASE" && !!regionalCode && REGIONAIS_PRAZO_SEMANAS.includes(regionalCode);

/**
 * Quando a base pode pedir de novo: 0h (Brasília) da segunda-feira, N semanas depois da semana do pedido. Conta do pedido,
 * e não do envio: quem pediu para 1 semana precisa conseguir pedir já na segunda seguinte (S22).
 */
export function fimDoPrazo(now: Date, semanas: number) {
  const hoje = new Date(`${diaDeHoje(now)}T00:00:00-03:00`);
  const desdeSegunda = (diaDaSemana(now) + 6) % 7;
  return new Date(hoje.getTime() + (semanas * 7 - desdeSegunda) * 86_400_000);
}

/** S34: dias de calendário (Brasília) entre dois pedidos: ontem à noite → hoje cedo = 1 dia. */
export function diasEntre(antes: Date, depois: Date) {
  const dia = (d: Date) => Date.parse(`${diaDeHoje(d)}T00:00:00Z`);
  return Math.round((dia(depois) - dia(antes)) / 86_400_000);
}
/** S34: pedido anterior há estes dias ou menos chama a atenção de quem aprova. */
export const PEDIDO_RECENTE_DIAS = 7;

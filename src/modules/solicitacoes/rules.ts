import type { Prioridade, SolicitacaoStatus } from "@/generated/prisma/enums";

/**
 * Regras puras de solicitações, separação e expedição (sem banco — testadas em rules.test.ts).
 * Fluxo (S4): PENDENTE → APROVADA → EM_SEPARACAO → SEPARADA → ENVIADA → RECEBIDA,
 * com RECUSADA (só de PENDENTE) e CANCELADA (de PENDENTE ou APROVADA).
 */

/**
 * Lacre = produto marcado "É lacre" ou com "lacre"/封条 no nome (mesma regra de EH_LACRE em queries.ts).
 * S13: a franquia só pede lacre (a base pode pedir lacre e insumo; S19).
 */
export function ehLacre(p: { lacre: boolean; name: string }): boolean {
  return p.lacre || /lacre/i.test(p.name) || p.name.includes("封条");
}

/** S20: tipo de pedido da franquia. */
export type TipoPedido = "INSUMOS" | "LACRES";

/**
 * S20: o pedido da franquia é de lacres (só lacres) ou de insumos (nenhum lacre). Misturar é recusado (retorna null).
 * Pedido só com itens fora do cadastro (sem produto) conta como insumos.
 */
/**
 * S24: os únicos lacres da franquia são o Door-to-Door (DZ) e o First Mile (FB), reconhecidos pelo nome.
 * Outros lacres (ex.: "Lacres 封条", 2025124) ficam só para as bases.
 */
export function lacreDaFranquia(p: { name: string }): "DZ" | "FB" | null {
  const n = p.name.toLowerCase();
  if (n.includes("door")) return "DZ";
  if (n.includes("first mile")) return "FB";
  return null;
}

export function tipoPedidoFranquia(produtos: { lacre: boolean; name: string }[]): TipoPedido | null {
  const lacres = produtos.filter(ehLacre).length;
  if (lacres === 0) return "INSUMOS";
  return lacres === produtos.length ? "LACRES" : null;
}

export type Acao = "aprovar" | "recusar" | "cancelar" | "iniciarSeparacao" | "separar" | "enviar" | "receber";

const FROM: Record<Acao, SolicitacaoStatus[]> = {
  aprovar: ["PENDENTE"],
  recusar: ["PENDENTE"],
  cancelar: ["PENDENTE", "APROVADA"],
  iniciarSeparacao: ["APROVADA"],
  separar: ["APROVADA", "EM_SEPARACAO"],
  enviar: ["SEPARADA"],
  receber: ["ENVIADA"],
};

export const TO: Record<Acao, SolicitacaoStatus> = {
  aprovar: "APROVADA",
  recusar: "RECUSADA",
  cancelar: "CANCELADA",
  iniciarSeparacao: "EM_SEPARACAO",
  separar: "SEPARADA",
  enviar: "ENVIADA",
  receber: "RECEBIDA",
};

/** Nome do status como a base vê (E9: separado, na expedição, enviado). */
export const STATUS_LABEL: Record<SolicitacaoStatus, string> = {
  PENDENTE: "Aguardando aprovação",
  APROVADA: "Aprovada",
  EM_SEPARACAO: "Em separação",
  SEPARADA: "Separada · na expedição",
  ENVIADA: "Enviada",
  RECEBIDA: "Recebida",
  RECUSADA: "Recusada",
  CANCELADA: "Cancelada",
};

export const PRIORIDADE_LABEL: Record<Prioridade, string> = { NORMAL: "Normal", URGENTE: "Urgente" };

/** Etapas mostradas na linha de progresso da base. */
export const ETAPAS: SolicitacaoStatus[] = ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA", "RECEBIDA"];

export const ABERTOS: SolicitacaoStatus[] = ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"];

/** Mensagem de erro se a ação não vale para o status atual, ou null. */
export function transitionError(acao: Acao, status: SolicitacaoStatus, number: string): string | null {
  if (FROM[acao].includes(status)) return null;
  if (acao === "enviar") {
    if (status === "ENVIADA" || status === "RECEBIDA") return `${number} já foi enviada.`;
    if (status === "CANCELADA" || status === "RECUSADA") return `${number} foi ${status === "CANCELADA" ? "cancelada" : "recusada"}. Não envie.`;
    return `${number} ainda está "${STATUS_LABEL[status]}": o almoxarifado não terminou de separar.`;
  }
  return `Não dá para fazer isso: ${number} está "${STATUS_LABEL[status]}".`;
}

/**
 * S25: etapas para onde o Admin/Dev pode voltar um pedido: qualquer etapa anterior à de agora, na linha de progresso.
 * Recusada e cancelada não voltam (nada a refazer); "Aguardando aprovação" não tem para onde voltar.
 */
export function etapasParaVoltar(status: SolicitacaoStatus): SolicitacaoStatus[] {
  const i = ETAPAS.indexOf(status);
  return i > 0 ? ETAPAS.slice(0, i) : [];
}

/** S25: mensagem de erro se o pedido não pode voltar de `de` para `para`, ou null. */
export function voltarError(de: SolicitacaoStatus, para: SolicitacaoStatus, number: string): string | null {
  if (de === "CANCELADA") return `${number} foi cancelada: não dá para voltar etapa.`;
  if (de === "RECUSADA") return `${number} foi recusada: não dá para voltar etapa.`;
  if (!etapasParaVoltar(de).length) return `${number} ainda está em "${STATUS_LABEL[de]}": não há etapa anterior.`;
  if (!etapasParaVoltar(de).includes(para)) return `Escolha uma etapa anterior a "${STATUS_LABEL[de]}".`;
  return null;
}

/** SOL-000123 */
/** Dias que a foto do envio fica guardada (pedido do Diogo, 2026-12-10). */
export const FOTO_ENVIO_DIAS = 37;
/** S35: dias que a foto da separação fica guardada (pedido do Diogo, 2026-12-16). */
export const FOTO_SEPARACAO_DIAS = 20;
/** S35: insumos à mostra e a caixa já fechada. As duas são opcionais. */
export const FOTOS_SEPARACAO = ["INSUMOS", "FECHADA"] as const;
export type FotoSeparacaoTipo = (typeof FOTOS_SEPARACAO)[number];

export const formatNumber = (n: number) => `SOL-${String(n).padStart(6, "0")}`;

// ------------------------------------------------------------------ Leitura da guia (expedição)

export type ScanCode = { id: string } | { number: number } | null;

/**
 * Interpreta o que o leitor (ou a digitação) entregou na tela da expedição.
 * O QR da guia traz o link do pedido (".../solicitacoes/<id>"); também aceita "SOL-000123", "SOL123" ou "123".
 */
/**
 * Endereço do QR do papel de envio e da guia: abre a Expedição com o pedido já na lista para enviar (pedido do Diogo,
 * 2026-12-14). Quem não é da expedição cai na página do pedido. Papel antigo (/solicitacoes/<id>) continua valendo.
 */
export const linkDoQr = (appUrl: string, id: string) => `${appUrl}/expedicao?pedido=${id}`;

export function parseScan(raw: string): ScanCode {
  const text = raw.trim();
  if (!text) return null;
  const link = text.match(/\/solicitacoes\/([A-Za-z0-9_-]{10,})/) ?? text.match(/\/expedicao\?(?:[^#]*&)?pedido=([A-Za-z0-9_-]{10,})/);
  if (link) return { id: link[1] };
  const num = text.toUpperCase().match(/^(?:SOL-?)?0*(\d{1,9})$/);
  if (num && Number(num[1]) > 0) return { number: Number(num[1]) };
  return null;
}

// ------------------------------------------------------------------ Quantidades

type Linha = { produtoId: string; label: string; max: number };

/**
 * Valida as quantidades informadas (aprovação ou separação) contra o máximo de cada item.
 * Ausente = máximo. Retorna o mapa produto → quantidade e se ficou parcial.
 */
export function planQuantities(linhas: Linha[], informado: Record<string, number | undefined>, opts: { etapa: string; permitirVazio?: boolean }) {
  const out = new Map<string, number>();
  let partial = false;
  for (const l of linhas) {
    const q = informado[l.produtoId] ?? l.max;
    if (!Number.isInteger(q) || q < 0) throw new Error(`${l.label}: quantidade inválida.`);
    if (q > l.max) throw new Error(`${l.label}: ${opts.etapa} ${q}, mas o máximo é ${l.max}.`);
    if (q < l.max) partial = true;
    out.set(l.produtoId, q);
  }
  // Pedido só com itens digitados (fora do cadastro) não tem nada de estoque para reservar ou separar.
  if (!opts.permitirVazio && [...out.values()].every((q) => q === 0)) throw new Error(`Informe ao menos um item com quantidade maior que zero.`);
  return { quantities: out, partial };
}

// ------------------------------------------------------------------ Cancelar item (S17)

/** Item digitado fora do cadastro (texto livre); `cancelado` aparece quando quem aprova o tirou do pedido. */
export type OutroItem = { nome: string; quantity: number; cancelado?: { motivo: string; em: string } };

/** Mensagem de erro se não dá para tirar um item agora, ou null. `ativos` = itens ainda valendo, contando este. */
export function cancelarItemError(status: SolicitacaoStatus, number: string, ativos: number): string | null {
  if (status !== "PENDENTE") return `Só dá para tirar um item enquanto ${number} aguarda aprovação.`;
  if (ativos <= 1) return "Este é o único item que sobrou. Para encerrar o pedido, use Recusar ou Cancelar pedido.";
  return null;
}

// ------------------------------------------------------------------ Solicitante mexe nos itens (S33)

/** Mensagem de erro se quem fez o pedido não pode mais adicionar nem excluir itens, ou null. Só enquanto aguarda aprovação. */
export function editarItensSolicitanteError(status: SolicitacaoStatus, number: string): string | null {
  if (status === "PENDENTE") return null;
  return `Só dá para adicionar ou excluir itens enquanto ${number} aguarda aprovação.`;
}

// ------------------------------------------------------------------ Editar quantidade (S21)

/** Mensagem de erro se não dá para mudar a quantidade pedida agora, ou null. Só enquanto aguarda aprovação. */
export function editarQuantidadeError(status: SolicitacaoStatus, number: string, atual: number, nova: number): string | null {
  if (status !== "PENDENTE") return `Só dá para mudar a quantidade enquanto ${number} aguarda aprovação.`;
  if (!Number.isInteger(nova) || nova < 1) return "Informe uma quantidade inteira maior que zero. Para tirar o item, use Cancelar item.";
  if (nova === atual) return "A quantidade é a mesma que já está no pedido.";
  return null;
}

// ------------------------------------------------------------------ Abas da lista

export type AbaKey = "abertas" | "PENDENTE" | "APROVADA" | "EM_SEPARACAO" | "SEPARADA" | "ENVIADA" | "RECEBIDA" | "ENCERRADAS";

/** Abas da lista de solicitações, na ordem do fluxo. A primeira é a padrão. */
export const ABAS: { key: AbaKey; statuses: SolicitacaoStatus[]; final: boolean }[] = [
  { key: "abertas", statuses: ABERTOS, final: false },
  { key: "PENDENTE", statuses: ["PENDENTE"], final: false },
  { key: "APROVADA", statuses: ["APROVADA"], final: false },
  { key: "EM_SEPARACAO", statuses: ["EM_SEPARACAO"], final: false },
  { key: "SEPARADA", statuses: ["SEPARADA"], final: false },
  { key: "ENVIADA", statuses: ["ENVIADA"], final: false },
  { key: "RECEBIDA", statuses: ["RECEBIDA"], final: true },
  { key: "ENCERRADAS", statuses: ["RECUSADA", "CANCELADA"], final: true },
];

/** Aba pedida na URL (?status=...). Vale um status ou "ENCERRADAS"; qualquer outra coisa é "abertas". */
export function abaDe(param: string | undefined) {
  return ABAS.find((a) => a.key === param && a.key !== "abertas") ?? ABAS[0]!;
}

/** Soma da aba a partir da contagem por status. */
export const totalDaAba = (aba: { statuses: SolicitacaoStatus[] }, porStatus: Partial<Record<SolicitacaoStatus, number>>) =>
  aba.statuses.reduce((n, st) => n + (porStatus[st] ?? 0), 0);


/** S30: mínimo de letras (sem contar espaços) do motivo de um pedido urgente. */
export const MOTIVO_URGENTE_MIN = 15;
export const letrasDoMotivo = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").length;

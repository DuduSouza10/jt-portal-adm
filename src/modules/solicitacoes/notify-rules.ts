/**
 * Quem é avisado de cada evento de uma solicitação, e com que texto (S7 em docs/regras-de-negocio.md).
 * Funções PURAS (testadas em notify-rules.test.ts). Quem resolve os públicos em usuários e grava é notify.ts.
 *
 * Igual ao sistema antigo de insumos: o sino do portal + cartão no Feishu, para "a outra parte" do evento.
 */
import type { SolicitacaoStatus } from "@/generated/prisma/enums";
import type { Template } from "@/lib/feishu/cards";
import { fmtDateTime } from "@/lib/format";
import { STATUS_LABEL } from "./rules";

/**
 * Públicos:
 * - suporte: quem responde as Dúvidas (`duvidas.responder`, inclusive o Dev), no sino e no PRIVADO do Feishu;
 * - aprovadores: quem tem `solicitacoes.aprovar` com alcance sobre a base que pediu;
 * - base: quem fez o pedido + quem pede por aquela base (`solicitacoes.criar`, vinculado à base);
 * - separacao: quem tem `expedicao.separar` com alcance sobre o almoxarifado que atende;
 * - expedicao: quem tem `expedicao.enviar` com alcance sobre o almoxarifado que atende;
 * - soExpedicao: da expedição, só quem não aprova nem separa (S36), no sino, no PRIVADO do Feishu e no grupo da expedição da regional.
 */
export type Publico = "suporte" | "aprovadores" | "base" | "separacao" | "expedicao" | "soExpedicao";

export type Evento =
  | { tipo: "criada" }
  | { tipo: "status"; to: SolicitacaoStatus; from: SolicitacaoStatus; nota?: string | null; parcial?: boolean }
  | { tipo: "voltou"; from: SolicitacaoStatus; to: SolicitacaoStatus; nota?: string | null }
  | { tipo: "comentario"; texto: string }
  | { tipo: "itemCancelado"; item: string; motivo: string };

export type Contexto = {
  number: string; // SOL-000123
  baseCode: string;
  baseName: string;
  urgente: boolean;
  temAlmoxarifado: boolean;
  /** O pedido já está com a expedição (separado ou enviado): mensagem da base vai para a expedição. */
  naExpedicao?: boolean;
  /** S36: há o grupo da expedição ou alguém só dela com o Feishu ligado? Se não, a equipe continua recebendo. */
  expedicaoResponde?: boolean;
  /** Quem fez a ação é "da base" (fez o pedido ou pede por aquela base)? */
  atorDaBase: boolean;
  atorNome: string;
};

export type Aviso = {
  publico: Publico;
  titulo: string;
  corpo: string;
  cor: Template;
  /** Link: "pedido" = página da solicitação; "mensagens" = a conversa dela; "expedicao" e "separacao" = filas. */
  link: "pedido" | "mensagens" | "expedicao" | "separacao";
  /** S28: além de atualizar o cartão do pedido, manda uma mensagem NOVA pedindo a confirmação (edição não notifica). */
  pedeRecebimento?: boolean;
};

const COR: Record<SolicitacaoStatus, Template> = {
  PENDENTE: "blue",
  APROVADA: "wathet",
  EM_SEPARACAO: "orange",
  SEPARADA: "violet",
  ENVIADA: "turquoise",
  RECEBIDA: "green",
  RECUSADA: "carmine",
  CANCELADA: "grey",
};

const cut = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

export function avisos(e: Evento, c: Contexto): Aviso[] {
  const n = c.number;
  const statusDaBase = (to: SolicitacaoStatus, corpo = "", parcial = false): Aviso => ({
    publico: "base",
    titulo: `${n}: ${STATUS_LABEL[to]}${parcial ? " (parcial)" : ""}`,
    corpo: cut(corpo),
    cor: parcial ? "yellow" : COR[to],
    link: "pedido",
  });

  switch (e.tipo) {
    case "criada":
      return [
        {
          publico: "aprovadores",
          titulo: `${c.urgente ? "🔥 URGENTE · " : ""}Nova solicitação ${n}`,
          corpo: `Base ${c.baseCode}. Aguardando aprovação.`,
          cor: c.urgente ? "red" : "blue",
          link: "pedido",
        },
      ];

    case "comentario": {
      const corpo = cut(`${c.atorNome}: ${e.texto}`);
      if (!c.atorDaBase) return [{ publico: "base", titulo: `💬 Nova mensagem em ${n}`, corpo, cor: "wathet", link: "mensagens" }];
      const titulo = `💬 ${c.baseCode} mandou mensagem em ${n}`;
      // S36: já saiu do almoxarifado: quem sabe do envio é a expedição, e a equipe de insumos não é mais cobrada.
      if (c.naExpedicao && c.expedicaoResponde) return [{ publico: "soExpedicao", titulo, corpo, cor: "wathet", link: "mensagens" }];
      // O suporte vem primeiro: no grupo da regional a mensagem se perdia no meio dos cartões dos pedidos.
      const out: Aviso[] = [{ publico: "suporte", titulo, corpo, cor: "wathet", link: "mensagens" }, { publico: "aprovadores", titulo, corpo, cor: "wathet", link: "mensagens" }];
      if (c.temAlmoxarifado) out.push({ publico: "separacao", titulo, corpo, cor: "wathet", link: "mensagens" });
      if (c.naExpedicao) out.push({ publico: "expedicao", titulo, corpo, cor: "wathet", link: "mensagens" });
      return out;
    }

    case "itemCancelado":
      // S17: quem aprova tirou um item; quem pediu precisa saber qual e por quê.
      return [{ publico: "base", titulo: `${n}: item cancelado`, corpo: cut(`${e.item}. Motivo: ${e.motivo}`), cor: "yellow", link: "pedido" }];

    case "voltou": {
      // S25: Admin/Dev voltou o pedido para refazer uma etapa. Avisa a base e quem precisa refazer ou parar.
      const corpo = cut(`${c.atorNome} voltou de "${STATUS_LABEL[e.from]}" para "${STATUS_LABEL[e.to]}".${e.nota ? ` Motivo: ${e.nota}` : ""}`);
      const out: Aviso[] = [{ publico: "base", titulo: `${n}: voltou para ${STATUS_LABEL[e.to]}`, corpo, cor: "yellow", link: "pedido" }];
      if (e.to === "PENDENTE") out.push({ publico: "aprovadores", titulo: `${n} voltou para aprovação`, corpo, cor: "yellow", link: "pedido" });
      if (c.temAlmoxarifado && (e.to === "APROVADA" || e.to === "EM_SEPARACAO")) out.push({ publico: "separacao", titulo: `${n} voltou: separar de novo`, corpo, cor: "orange", link: "separacao" });
      // Estava na expedição (separada) e saiu dela: não enviar. Voltou para "separada" depois de enviada: enviar de novo.
      if (c.temAlmoxarifado && e.from === "SEPARADA" && e.to !== "SEPARADA") out.push({ publico: "expedicao", titulo: `${n} voltou: não enviar`, corpo, cor: "yellow", link: "pedido" });
      if (e.to === "SEPARADA") out.push({ publico: "expedicao", titulo: `${n} voltou para a expedição`, corpo, cor: "violet", link: "expedicao" });
      return out;
    }

    case "status":
      switch (e.to) {
        case "APROVADA":
          return [
            statusDaBase("APROVADA", e.nota ?? ""),
            { publico: "separacao", titulo: `Nova para separar: ${n}`, corpo: `Base ${c.baseCode}.`, cor: c.urgente ? "red" : "orange", link: "separacao" },
          ];
        case "RECUSADA":
          return [statusDaBase("RECUSADA", e.nota ? `Motivo: ${e.nota}` : "")];
        case "CANCELADA": {
          const corpo = e.nota ? `Motivo: ${e.nota}` : "";
          // Cancelou quem pediu: avisa quem aprova (e o almoxarifado, se já estava aprovada). Senão, avisa a base.
          const out: Aviso[] = c.atorDaBase
            ? [{ publico: "aprovadores", titulo: `${n} cancelada pela base`, corpo: cut(corpo), cor: "grey", link: "pedido" }]
            : [statusDaBase("CANCELADA", corpo)];
          if (c.temAlmoxarifado && e.from !== "PENDENTE")
            out.push({ publico: "separacao", titulo: `${n} cancelada: não separar`, corpo: cut(corpo), cor: "grey", link: "pedido" });
          return out;
        }
        case "EM_SEPARACAO":
          return [statusDaBase("EM_SEPARACAO")];
        case "SEPARADA":
          return [
            statusDaBase("SEPARADA", e.parcial ? "Separada com menos itens que o aprovado." : "", !!e.parcial),
            {
              publico: "expedicao",
              titulo: `Pronto para envio: ${n}`,
              corpo: `Base ${c.baseCode}${e.parcial ? " · separação parcial" : ""}. Carregar e confirmar o envio.`,
              cor: "green",
              link: "expedicao",
            },
          ];
        case "ENVIADA":
          // S28: pede para a base confirmar quando chegar.
          return [{ ...statusDaBase("ENVIADA", [e.nota, "Quando chegar, confirme o recebimento."].filter(Boolean).join(" · ")), pedeRecebimento: true }];
        case "RECEBIDA":
          // S28: Admin e Dev sabem de cada confirmação, no sino e no privado; o grupo da regional segue recebendo.
          return [
            { publico: "suporte", titulo: `✅ ${c.baseCode} confirmou o recebimento de ${n}`, corpo: cut(`Por ${c.atorNome}.${e.nota ? ` Observação: ${e.nota}` : ""}`), cor: "green", link: "pedido" },
            { publico: "separacao", titulo: `${n}: recebida pela base`, corpo: cut(e.nota ?? ""), cor: "green", link: "pedido" },
          ];
        default:
          return [];
      }
  }
}

/** Rota no Feishu de cada público (ver lib/feishu/outbox.ts). */
export const ROTA = { suporte: "base", aprovadores: "equipe", separacao: "equipe", expedicao: "expedicao", soExpedicao: "base", base: "base" } as const;

/** Item do pedido como o cartão do Feishu mostra. */
export type ItemResumo = { codigo: string; nome: string; unidade: string; pedido: number; aprovado: number | null; separado: number | null; cancelado?: boolean };
/** `detalhe` troca o "fora do cadastro" (ex.: ativo com a plaqueta). */
export type OutroItemResumo = { nome: string; quantity: number; detalhe?: string };

/** Quantos itens aparecem no cartão; o resto vira "e mais N". O cartão do Feishu tem limite de tamanho. */
export const MAX_ITENS_NO_CARTAO = 15;

/**
 * Linhas do cartão do Feishu com o pedido em si: quando foi feito, o status de agora e o que foi pedido, com as
 * quantidades (e o que foi aprovado/separado, se for diferente do pedido). Pura (testada em notify-rules.test.ts).
 * `escape` é o escapeMd do Feishu (texto digitado pelo usuário não pode virar tag).
 */
export function resumoPedido(
  p: { criadaEm: Date; status: SolicitacaoStatus; itens: ItemResumo[]; outros?: OutroItemResumo[] },
  escape: (s: string) => string,
): string[] {
  const itens = p.itens.filter((i) => !i.cancelado);
  const linhasItens = itens.map((i) => {
    const extras: string[] = [];
    if (i.aprovado !== null && i.aprovado !== i.pedido) extras.push(`aprovado ${i.aprovado}`);
    if (i.separado !== null && i.separado !== (i.aprovado ?? i.pedido)) extras.push(`separado ${i.separado}`);
    return `• ${escape(i.nome)} (${escape(i.codigo)}): **${i.pedido} ${escape(i.unidade)}**${extras.length ? ` · ${extras.join(" · ")}` : ""}`;
  });
  const linhasOutros = (p.outros ?? []).map((o) => `• ${escape(o.nome)}: **${o.quantity}** · ${escape(o.detalhe ?? "fora do cadastro")}`);
  const todas = [...linhasItens, ...linhasOutros];
  const mostradas = todas.slice(0, MAX_ITENS_NO_CARTAO);
  if (todas.length > mostradas.length) mostradas.push(`• … e mais ${todas.length - mostradas.length} item(ns). Veja todos na solicitação.`);
  return [
    `**Solicitada em:** ${fmtDateTime(p.criadaEm)}   **Status atual:** ${STATUS_LABEL[p.status]}`,
    todas.length ? `**Itens pedidos (${todas.length}):**\n${mostradas.join("\n")}` : "",
  ];
}

/** Uma linha do andamento do pedido (criação e mudanças de status), do mais antigo ao mais novo. */
export type EntradaHistorico = { status: SolicitacaoStatus | null; quando: Date; quem: string | null; nota: string | null };

/** Quantas entradas do andamento cabem no cartão (as mais recentes). */
export const MAX_ANDAMENTO_NO_CARTAO = 8;

/**
 * O cartão inteiro de uma solicitação no Feishu. É sempre o retrato do pedido AGORA: o mesmo cartão é editado a cada
 * mudança de status (cabeçalho, cor, status, itens e andamento), em vez de mandar um cartão por evento.
 * `ultima` = o aviso deste evento para quem o recebe ("Nova para separar: SOL-000123"); fica de fora nas edições silenciosas.
 */
export function cartaoPedido(
  p: {
    numero: string;
    urgente: boolean;
    status: SolicitacaoStatus;
    baseCode: string;
    baseName: string;
    criadaEm: Date;
    itens: ItemResumo[];
    outros?: OutroItemResumo[];
    historico: EntradaHistorico[];
    ultima?: { titulo: string; corpo: string } | null;
  },
  escape: (s: string) => string,
): { titulo: string; cor: Template; linhas: string[] } {
  const aberta = p.status === "PENDENTE";
  const [cabecalho, itens] = resumoPedido({ criadaEm: p.criadaEm, status: p.status, itens: p.itens, outros: p.outros }, escape);
  const recentes = p.historico.slice(-MAX_ANDAMENTO_NO_CARTAO);
  const andamento = recentes.map((h) => {
    const que = h.status ? STATUS_LABEL[h.status] : "Solicitada";
    const nota = h.nota ? ` — ${escape(cut(h.nota, 80))}` : "";
    return `• ${fmtDateTime(h.quando)} · **${que}**${h.quem ? ` · ${escape(h.quem)}` : ""}${nota}`;
  });
  return {
    titulo: `${p.urgente ? "🔥 " : ""}${p.numero} · ${STATUS_LABEL[p.status]}`,
    cor: p.urgente && aberta ? "red" : COR[p.status],
    linhas: [
      `**Base:** ${escape(p.baseCode)} — ${escape(p.baseName)}`,
      p.ultima ? `🔔 **${escape(p.ultima.titulo)}**${p.ultima.corpo ? ` — ${escape(p.ultima.corpo)}` : ""}` : "",
      cabecalho,
      itens,
      andamento.length ? `**Andamento:**\n${andamento.join("\n")}` : "",
    ],
  };
}

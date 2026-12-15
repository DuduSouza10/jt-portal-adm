/**
 * Assistente das Dúvidas (E26): regras puras, sem banco. Entende a mensagem por palavras-chave e monta a resposta
 * com a situação real da pessoa (montada em bot.service.ts). Não usa IA: não tem custo e não inventa resposta.
 * Quando não sabe, ou a pessoa pede, chama a equipe (que recebe o aviso como antes).
 */
import { fmtDate, fmtDateTime } from "@/lib/format";
import { diaDaSemana } from "@/modules/solicitacoes/limites";

export type Intencao =
  | "humano"
  | "senha"
  | "cancelar"
  | "anexo"
  | "urgente"
  | "recusado"
  | "naoConsigoPedir"
  | "recebimento"
  | "statusPedido"
  | "basesErradas"
  | "produtoNaoAparece"
  | "outrosLacres"
  | "equipamento"
  | "quantidade"
  | "franquiaProdutos"
  | "dias"
  | "comoPedir"
  | "agradecimento"
  | "saudacao";

type Status = "PENDENTE" | "APROVADA" | "EM_SEPARACAO" | "SEPARADA" | "ENVIADA" | "RECEBIDA" | "RECUSADA" | "CANCELADA";

export type Pedido = { id: string; numero: string; status: Status; baseCode: string; desde: Date; motivo: string | null };

/** Situação de uma base da pessoa para pedir agora (vem de avisosDoPedido). */
export type SituacaoBase = {
  code: string;
  tipo: "BASE" | "FRANQUIA";
  emAndamento: string | null;
  cicloAte: Date | null;
  foraDoDia: boolean;
  jaFez: boolean;
};

export type Contexto = {
  nome: string;
  /** Tipo principal da pessoa: franquia se alguma base dela é franquia. Null = sem base. */
  tipo: "BASE" | "FRANQUIA" | null;
  bases: SituacaoBase[];
  /** Quem aprova não entra em ciclo, dia nem limites. */
  isento: boolean;
  podeEscolherBases: boolean;
  ultimoPedido: Pedido | null;
  agora: Date;
};

export type Resposta = { texto: string; chamarEquipe: boolean };

/** Minúsculas, sem acento, espaços simples. */
export function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const NAO = "(?:nao|n|nem|num)";

/** Ordem importa: o primeiro que bater vale. */
const REGRAS: [Intencao, RegExp][] = [
  ["humano", new RegExp(`\\b(atendente|humano|pessoa de verdade|falar com (?:alguem|a equipe|equipe|o suporte|suporte|voces|vcs|um atendente|uma pessoa)|chama(?:r)? (?:a )?equipe|${NAO} (?:resolveu|ajudou|funcionou|era isso|e isso))\\b`)],
  ["senha", /\b(senha|esqueci (?:meu|o) (?:login|usuario|acesso)|nao consigo (?:entrar|logar|acessar))\b/],
  ["cancelar", /\b(cancel\w*|desist\w*|excluir (?:o |a |meu |minha )?(?:pedido|solicitac\w*)|apagar (?:o |a |meu |minha )?(?:pedido|solicitac\w*))/],
  ["anexo", /\b(foto|fotos|imagem|imagens|audio|audios|anexo|anexar|print)\b/],
  ["urgente", /\b(urgente|urgencia|emergencia|com pressa|preciso hoje|hoje mesmo)\b/],
  ["recusado", /\b(recusad\w*|recusaram|negad\w*|negaram|reprovad\w*)\b/],
  [
    "naoConsigoPedir",
    new RegExp(
      [
        `${NAO} (?:consigo|consegui|da|deu|deixa|to conseguindo|estou conseguindo|tô conseguindo)\\b.{0,30}\\b(?:pedir|pedido|solicit\\w*|abrir|fazer|criar|enviar|mandar)`,
        `(?:quando|que dia|qnd|qdo|qual dia) (?:eu )?(?:posso|vou poder|consigo|da pra|da para|libera)`,
        `(?:pedir|solicitar|fazer|abrir) (?:um |uma |outro |outra )?(?:pedido |solicitacao )?(?:de novo|novamente|outra vez)`,
        `\\b(?:bloquead\\w*|travad\\w*|desabilitad\\w*|botao (?:cinza|apagado))`,
        `${NAO} (?:aparece|tem) (?:o )?botao`,
        // "Enviar pedido" apagado / não clica / não registra (o que mais chegou em dez/2026).
        `(?:opcao|botao) (?:de |do )?(?:enviar|envio)`,
        `enviar pedido.{0,40}(?:${NAO}|apagad|cinza|selecion|clic|habilit)`,
        `\b(?:selecionavel|clicavel)\b`,
        `envio ${NAO} (?:e |foi |esta |ta )?(?:registrad\w*|enviad\w*|funciona)`,
      ].join("|"),
    ),
  ],
  ["recebimento", /(confirm\w* (?:o )?receb\w*|como (?:eu )?(?:confirmo|marco|dou baixa)|ja recebi|marcar como recebid\w*|chegou aqui)/],
  [
    "statusPedido",
    /(\b(?:meu|minha|o|a|nosso|nossa) (?:pedido|solicitac\w*|lacres?|insumos?)\b.{0,40}\b(?:chega|chegou|vem|veio|esta|ta|status|onde|anda|andamento|enviad\w*|separad\w*|aprovad\w*)|\b(?:nao (?:chegou|recebi|veio)|quando (?:chega|vem|vai chegar|vao enviar|vai ser enviad\w*)|previsao|cade|onde (?:esta|ta) (?:o|a|meu|minha)|status do)\b)/,
  ],
  ["basesErradas", /\b(minhas bases|base errad\w*|base (?:esta|ta) errad\w*|bases errad\w*|(?:trocar|mudar|alterar|corrigir) (?:de |a |minha |as |minhas )?bases?|nao (?:e|eh) (?:a )?minha base|cadastr\w* errad\w*|estou como|to como|base (?:no meu )?cadastro)\b/],
  ["produtoNaoAparece", /(\b(?:produto|item|insumo|lacre)s? (?:que )?(?:nao|n) (?:aparece|aparecem|tem|esta|estao)|\bnao (?:acho|encontro|achei|encontrei) (?:o |a |os |as )?(?:produto|item|insumo|lacre)|\bnao aparece (?:o |a )?(?:produto|item|insumo|lacre))/],
  ["quantidade", /\b(acima do disponivel|quantidade|quantos posso|limite|mandar mais|enviar mais|mais lacres|precis\w* de mais)\b/],
  ["franquiaProdutos", /(\bso (?:tem |da pra pedir |da para pedir |posso pedir |pode pedir )?lacres?\b|\boutros (?:produtos|itens|insumos)\b|\bapenas lacres?\b|\bnao tem (?:outros|insumos?)\b)/],
  ["outrosLacres", /\b(last mil+e?|lacres? (?:de |da |do )?(?:outro tipo|outra operacao)|outros lacres|nenhum desses (?:sao )?(?:os )?lacres)\b/],
  ["equipamento", /\b(note?book|notbook|computador|celular|smartphone|tablet|coletor|pda)s?\b/],
  ["dias", /\b(que dias?|quais dias|dia de (?:pedir|pedido|solicitar|solicitacao)|dias de pedido|segunda|terca|fim de semana|sabado|domingo)\b/],
  [
    "comoPedir",
    /(como (?:eu |que )?(?:faco|faz|fazer|posso|consigo|devo)? ?(?:pra|para)? ?(?:pedir|solicitar|fazer (?:um |o |uma |a )?(?:pedido|solicitac\w*))|como (?:pedir|solicitar|peco|solicito)|\bpedir (?:o |os )?lacres?\b|\bsolicitar (?:o |os )?lacres?\b|onde (?:eu )?(?:peco|pedir|solicito|solicitar)|como funciona)/,
  ],
  ["agradecimento", /^(?:nao tenho (?:nenhuma )?duvidas?|ok+a*y*|okay+|blz|beleza|obrigad[oa]s?|obg|valeu|vlw|show|perfeito|certo|entendi|ta bom|ta certo|tudo bem|otimo|top|joia|massa|de boa|👍|🙏)(?:[\s!.,]+(?:obrigad[oa]s?|obg|valeu|vlw|👍|🙏))?[\s!.,]*$/],
  ["saudacao", /^(?:oi+e?|ola|bom dia|boa tarde|boa noite|e ai|opa|hello|alo)(?:[\s,!.]+(?:tudo bem|td bem|tudo bom|como vai)\??)?[\s!.,?]*$/],
];

/** Qual assunto a mensagem trata, ou null se o assistente não reconhece. */
export function detectarIntencao(texto: string): Intencao | null {
  const t = normalizar(texto);
  if (!t) return null;
  for (const [intencao, re] of REGRAS) if (re.test(t)) return intencao;
  return null;
}

const RODAPE = "\n\nSe não resolveu, escreva \"falar com a equipe\".";
const CHAMEI = "Chamei a equipe do Supply Dock: eles respondem aqui mesmo, e você recebe o aviso no sino e no Feishu.";

const ETAPA: Record<Status, string> = {
  PENDENTE: "Aguardando aprovação",
  APROVADA: "Aprovada",
  EM_SEPARACAO: "Em separação",
  SEPARADA: "Separada, aguardando a expedição",
  ENVIADA: "Enviada",
  RECEBIDA: "Recebida",
  RECUSADA: "Recusada",
  CANCELADA: "Cancelada",
};

const PROXIMO_PASSO: Record<Status, string> = {
  PENDENTE: "Agora ela espera a aprovação do responsável pela sua base.",
  APROVADA: "Já foi aprovada e o almoxarifado vai separar os itens.",
  EM_SEPARACAO: "O almoxarifado está separando os itens.",
  SEPARADA: "Já está separada e aguarda a expedição carregar para envio.",
  ENVIADA: "Já foi enviada. Quando chegar, abra a solicitação e clique em \"Confirmar recebimento\".",
  RECEBIDA: "Já consta como recebida.",
  RECUSADA: "Ela foi recusada, e você já pode fazer uma nova.",
  CANCELADA: "Ela foi cancelada, e você já pode fazer uma nova.",
};

const ABERTO: Status[] = ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"];
const link = (p: Pedido) => `/solicitacoes/${p.id}`;
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0]?.replace(/^./, (c) => c.toUpperCase()) ?? "";
const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Próxima segunda-feira (data) no horário de Brasília. */
function proximaSegunda(agora: Date) {
  const dia = diaDaSemana(agora);
  const faltam = (8 - dia) % 7 || 7;
  return new Date(agora.getTime() + faltam * 86_400_000);
}

function descreverPedido(p: Pedido) {
  const linha = `A solicitação ${p.numero} (${p.baseCode}) está "${ETAPA[p.status]}" desde ${fmtDateTime(p.desde)}. ${PROXIMO_PASSO[p.status]}`;
  const motivo = p.status === "RECUSADA" && p.motivo ? `\nMotivo informado: ${p.motivo}` : "";
  return `${linha}${motivo}\nVer: ${link(p)}`;
}

/**
 * Por que a pessoa não consegue pedir agora (null = nada travando). Com várias bases, cada base vira uma linha com o
 * que trava ela, e as explicações que valem para todas (um pedido por vez, dias de pedido) aparecem uma vez só.
 */
function bloqueios(bases: SituacaoBase[], agora: Date): string | null {
  const linhas: string[] = [];
  let andamento = false;
  let foraDoDia = false;
  for (const b of bases) {
    const partes: string[] = [];
    if (b.emAndamento) {
      partes.push(`a solicitação ${b.emAndamento} ainda está em andamento`);
      andamento = true;
    }
    if (b.cicloAte && b.cicloAte > agora)
      partes.push(
        b.tipo === "FRANQUIA"
          ? `já fez o pedido de lacres deste ciclo e pode pedir de novo a partir de ${fmtDateTime(b.cicloAte)}`
          : `está no ciclo de pedidos e pode fazer uma nova solicitação a partir de ${fmtDateTime(b.cicloAte)}`,
      );
    else if (b.jaFez) partes.push("já fez a solicitação deste ciclo");
    if (b.tipo === "BASE" && b.foraDoDia) foraDoDia = true;
    if (partes.length) linhas.push(`${b.code}: ${partes.join("; ")}.`);
  }
  if (!linhas.length && !foraDoDia) return null;
  const blocos: string[] = [];
  if (linhas.length) blocos.push(linhas.length === 1 ? linhas[0] : linhas.map((l) => `• ${l}`).join("\n"));
  if (andamento) blocos.push("Só dá para fazer outra solicitação depois que a anterior for recebida, recusada ou cancelada. Quando ela chegar, confirme o recebimento nela.");
  if (foraDoDia)
    blocos.push(`As bases só fazem solicitações às segundas e terças-feiras (horário de Brasília). A próxima é ${fmtDate(proximaSegunda(agora))}. Em urgência, o Admin pode liberar a base por hoje: escreva "urgente" que eu chamo a equipe.`);
  return blocos.join("\n\n");
}

const ok = (texto: string): Resposta => ({ texto: texto + RODAPE, chamarEquipe: false });
const chamar = (texto: string): Resposta => ({ texto: texto ? `${texto}\n\n${CHAMEI}` : CHAMEI, chamarEquipe: true });

function comoPedir(c: Contexto) {
  if (c.tipo === "FRANQUIA")
    return "Para pedir: no menu, abra Solicitar lacres, escolha o lacre (Door-to-Door DZ ou First Mile FB), informe a quantidade e envie. A franquia pode pedir qualquer dia, um pedido de lacres por ciclo.\nAbrir: /solicitacoes/nova";
  return "Para pedir: no menu, abra Solicitar insumos, escolha os itens (insumos e lacres aparecem juntos, só o que o almoxarifado da sua regional tem agora), informe o número de pessoas na base e envie. As bases de SPN também escolhem se os insumos são para 1 ou 2 semanas. As bases pedem às segundas e terças-feiras.\nAbrir: /solicitacoes/nova";
}

/** Monta a resposta do assistente para a mensagem. Null intenção = não sabe: chama a equipe. */
export function responder(intencao: Intencao | null, c: Contexto): Resposta {
  const p = c.ultimoPedido;
  switch (intencao) {
    case null:
      return chamar("Ainda não sei responder isso sozinho.");
    case "humano":
      return chamar("Certo!");
    case "saudacao":
      return {
        texto:
          `Olá, ${primeiroNome(c.nome)}! Sou o assistente do Supply Dock. Posso ajudar com:\n` +
          "• por que não consigo fazer uma solicitação\n• onde está o meu pedido\n• como pedir e em quais dias\n• como cancelar ou confirmar o recebimento\n\n" +
          "Escreva a sua dúvida. Se eu não souber, chamo a equipe.",
        chamarEquipe: false,
      };
    case "agradecimento":
      return { texto: "Por nada! Se precisar, é só escrever aqui. 🙂", chamarEquipe: false };
    case "senha":
      return chamar(
        "Dá para entrar sem senha pelo botão \"Login Feishu - Bases Próprias\" na tela de login. Para trocar a senha, já dentro do portal: Minha conta → Senha (/conta/senha).",
      );
    case "anexo":
      return ok("Aqui no balão, e nas mensagens de cada solicitação, dá para mandar foto (botão de imagem) e áudio (botão do microfone), de até 4 MB. Fotos e áudios ficam guardados por 7 dias e depois são apagados; a mensagem continua.");
    case "urgente": {
      if (c.tipo === "FRANQUIA") return chamar("A franquia pode pedir qualquer dia, então não precisa de liberação de dia.");
      return chamar("Fora de segunda e terça, a base só pede se o Admin ou o Dev liberar a base por hoje. Já pedi para a equipe ver a sua urgência.");
    }
    case "cancelar": {
      const geral = "Dá para cancelar uma solicitação enquanto ela está \"Aguardando aprovação\" ou \"Aprovada\": abra a solicitação e clique em Cancelar (informe o motivo). Depois que entra em separação, só a equipe consegue mexer.";
      if (p && (p.status === "PENDENTE" || p.status === "APROVADA")) return ok(`${geral}\n\nA sua solicitação ${p.numero} ainda pode ser cancelada: ${link(p)}`);
      if (p && ABERTO.includes(p.status)) return chamar(`A sua solicitação ${p.numero} já está "${ETAPA[p.status]}", então não dá para cancelar pelo portal.`);
      return ok(geral);
    }
    case "recusado": {
      if (p && p.status === "RECUSADA") return ok(descreverPedido(p));
      return ok("Quando uma solicitação é recusada, o motivo aparece nela e no aviso do sino. Depois de recusada, você já pode fazer uma nova." + (p ? `\n\nA sua última: ${descreverPedido(p)}` : ""));
    }
    case "naoConsigoPedir": {
      if (!c.tipo) return chamar("O seu cadastro ainda não tem uma base vinculada, por isso não dá para pedir.");
      if (c.isento) return chamar("O seu tipo de acesso não tem ciclo nem dia de pedido, então não achei um bloqueio.");
      const motivos = bloqueios(c.bases, c.agora);
      if (motivos) return ok(motivos);
      return chamar(
        `Pelo que vejo, ${c.bases.map((b) => b.code).join(", ")} pode fazer uma solicitação agora (/solicitacoes/nova). Se o botão "Enviar pedido" continua apagado, confira: todos os itens têm quantidade? O número de pessoas na base está preenchido? Se aparece algum erro na tela, mande aqui o que ele diz (ou um print) para a equipe ver.`,
      );
    }
    case "statusPedido": {
      if (!p) return ok(`Não encontrei nenhuma solicitação das suas bases ainda.\n\n${comoPedir(c)}`);
      return ok(descreverPedido(p));
    }
    case "recebimento": {
      const geral = "Quando o pedido chegar, abra a solicitação (menu Solicitações) e clique em \"Confirmar recebimento\". Só depois disso a base consegue fazer uma nova solicitação.";
      if (p && p.status === "ENVIADA") return ok(`${geral}\n\nA sua solicitação ${p.numero} está enviada e esperando a confirmação: ${link(p)}`);
      if (p && ABERTO.includes(p.status)) return ok(`${geral}\n\nA sua solicitação ${p.numero} ainda está "${ETAPA[p.status]}": o botão aparece depois que ela for enviada.`);
      return ok(geral);
    }
    case "basesErradas": {
      const atuais = c.bases.length ? `Hoje o seu cadastro tem: ${c.bases.map((b) => b.code).join(", ")}.` : "Hoje o seu cadastro não tem nenhuma base.";
      if (c.podeEscolherBases) return ok(`${atuais} Você mesmo escolhe as bases que acompanha em Minhas bases: /minhas-bases`);
      return chamar(`${atuais} Quem ajusta as bases do cadastro é a equipe. Se puder, já escreva aqui quais são as bases certas.`);
    }
    case "produtoNaoAparece":
      if (c.tipo === "FRANQUIA") return ok("A franquia pede só os lacres Door-to-Door (DZ) e First Mile (FB). Se um deles não aparece, o almoxarifado está sem estoque dele agora.");
      return ok(
        "Na tela de pedido só aparecem os itens que o almoxarifado da sua regional tem em estoque agora. Se precisar de algo que não aparece, digite o nome no campo de busca e adicione mesmo assim: ele vai no pedido como \"Fora do cadastro\" e quem aprova confere com o almoxarifado.",
      );
    case "quantidade":
      return ok(
        "O portal não mostra a quantidade em estoque. Se você pedir mais do que o almoxarifado tem, aparece \"quantidade acima do disponível\": diminua a quantidade e envie de novo. Quem aprova também pode ajustar a quantidade do pedido.\n\nSe a sua base precisa de mais do que isso, escreva aqui a quantidade e o motivo (número de pessoas, volume do dia) que a equipe avalia.",
      );
    case "outrosLacres":
      return ok("Pelo Supply Dock só temos dois lacres: o Door-to-Door (DZ) e o First Mile (FB). Outros lacres, como os de Last Mile, não são pedidos por aqui.");
    case "equipamento":
      return ok("Equipamentos como notebook, computador, celular e coletor não são pedidos pelo Supply Dock. Para isso, fale direto no Feishu com Eduardo Panissa Filho.");
    case "franquiaProdutos":
      if (c.tipo === "FRANQUIA") return ok("Isso mesmo: pelo portal, a franquia pede só lacres, o Lacre Door-to-Door (DZ) e o Lacre First Mile (FB), em Solicitar lacres.");
      return ok("A base pede insumos e lacres em Solicitar insumos. Só aparecem os itens que o almoxarifado da sua regional tem agora.");
    case "dias":
      if (c.tipo === "FRANQUIA") return ok("A franquia pode pedir qualquer dia da semana, um pedido de lacres por ciclo.");
      return ok(`As bases fazem solicitações às segundas e terças-feiras (até 23h59 de terça, horário de Brasília). Hoje é ${capitalizar(new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" }).format(c.agora))}. Franquias podem pedir qualquer dia.`);
    case "comoPedir":
      return ok(comoPedir(c));
  }
}

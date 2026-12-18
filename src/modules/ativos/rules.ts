/** Regras puras dos ativos (patrimônio). Testadas em rules.test.ts. */

export const ATIVO_STATUS = ["ESTOQUE", "EM_OPERACAO", "OCIOSO", "RESERVADO", "EM_TRANSITO", "BAIXA"] as const;
export type AtivoStatus = (typeof ATIVO_STATUS)[number];
export const ATIVO_ESTADOS = ["NOVO", "BOM", "REGULAR", "EM_MANUTENCAO", "SUCATA"] as const;
export type AtivoEstado = (typeof ATIVO_ESTADOS)[number];

/** Como a plaqueta é guardada: maiúscula e sem espaço. Se o QR trouxer um link, vale o último trecho. */
export function normalizarPlaqueta(lido: string) {
  const limpo = lido.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  return (limpo.split("/").pop() ?? "").replace(/\s+/g, "").toUpperCase();
}

/** HQ00001234, ABC1100001, SP04000001, MG06000001, XYZ1200001: prefixo de letra e terminação numérica. */
export const plaquetaValida = (p: string) => /^[A-Z][A-Z0-9]{0,4}\d{5,9}$/.test(p);

/** Motivo para o ativo não poder ser separado agora, ou null. */
export function erroParaSeparar(a: { plaqueta: string; status: AtivoStatus; estado: AtivoEstado }): string | null {
  if (a.status === "BAIXA") return `O ativo ${a.plaqueta} está em baixa e não pode ser enviado.`;
  if (a.estado === "SUCATA") return `O ativo ${a.plaqueta} está como sucata e não pode ser enviado.`;
  if (a.estado === "EM_MANUTENCAO") return `O ativo ${a.plaqueta} está em manutenção e não pode ser enviado.`;
  if (a.status === "RESERVADO") return `O ativo ${a.plaqueta} já está separado em outro pedido.`;
  if (a.status === "EM_TRANSITO") return `O ativo ${a.plaqueta} está em trânsito: falta confirmarem o recebimento dele.`;
  return null;
}

// ------------------------------------------------------------------ Feishu Base da matriz

/**
 * Nome dos campos na tabela da matriz, copiados da página "Ajuste Inventário de ativos" em 2026-12-10 (os erros de
 * acento são de lá). Antes de ligar o envio, conferir de novo pela API: o nome precisa ser idêntico.
 */
export const CAMPOS_FEISHU = {
  plaqueta: "Plaqueta 资产标签",
  centroCusto: "CC",
  status: "Status Ativo 活動狀態",
  usuario: "Usuario (Uso Proprio) 挂账人",
} as const;

/** "Reservado" é só nosso: para a matriz, vale o status que o ativo tinha antes da separação. */
export type StatusMatriz = Exclude<AtivoStatus, "RESERVADO">;

/**
 * Opções conferidas na matriz: ESTOQUE, EM OPERAÇÃO e OCIOSO. "BAIXA" sozinha não existe lá: são três (por venda, por
 * furto/roubo e por manutenção), então dar baixa vai precisar do motivo antes de poder ser enviada.
 *
 * A matriz não tem "reservado" nem "em trânsito": quando sai para a base, já é EM OPERAÇÃO no nome da pessoa.
 */
export const STATUS_FEISHU: Record<StatusMatriz, string> = {
  ESTOQUE: "ESTOQUE",
  EM_OPERACAO: "EM OPERAÇÃO",
  EM_TRANSITO: "EM OPERAÇÃO",
  OCIOSO: "OCIOSO",
  BAIXA: "BAIXA",
};

export type RetratoFeishu = { centroCusto: string | null; baseCode: string; status: StatusMatriz; pessoa: { nome: string; feishuOpenId: string | null } | null };

/** O que mudaria no registro da matriz (só os campos diferentes) e o que falta para poder enviar. */
export function simularFeishu(antes: RetratoFeishu, depois: RetratoFeishu) {
  const cc = (r: RetratoFeishu) => r.centroCusto ?? `(sem CC: ${r.baseCode})`;
  const pares: [string, string, string][] = [
    [CAMPOS_FEISHU.centroCusto, cc(antes), cc(depois)],
    [CAMPOS_FEISHU.status, STATUS_FEISHU[antes.status], STATUS_FEISHU[depois.status]],
    [CAMPOS_FEISHU.usuario, antes.pessoa?.nome ?? "", depois.pessoa?.nome ?? ""],
  ];
  const campos = Object.fromEntries(pares.filter(([, de, para]) => de !== para).map(([c, de, para]) => [c, { de, para }]));
  const pendencias: string[] = [];
  if (!depois.centroCusto) pendencias.push(`A base ${depois.baseCode} está sem centro de custo.`);
  if (depois.pessoa && !depois.pessoa.feishuOpenId) pendencias.push(`${depois.pessoa.nome} ainda não entrou pelo Feishu: falta o ID da pessoa.`);
  return { campos, pendencias };
}

/**
 * O código de barras da nota (DANFE) é a chave de acesso de 44 números; o número da nota são os 9 dígitos das posições
 * 26 a 34. Outra leitura qualquer volta como veio.
 */
export function numeroDaNota(lido: string) {
  const d = lido.replace(/\D/g, "");
  return d.length === 44 ? String(Number(d.slice(25, 34))) : lido.trim();
}

/** Campos lidos pela câmera: o código é longo e costuma vir em código de barras. */
export const COM_CAMERA: ReadonlySet<string> = new Set(["serie", "imei", "notaFiscal"]);

/** Fotos obrigatórias no cadastro do ativo (pedido do Diogo, 2026-12-18). */
export const FOTOS_CADASTRO = ["PLAQUETA", "ATIVO"] as const;
export type FotoCadastro = (typeof FOTOS_CADASTRO)[number];

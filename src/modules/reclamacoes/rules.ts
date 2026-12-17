import { z } from "zod";

/** E35 — reclamações (pedido do Diogo, 2026-12-17). Regras puras, testadas em rules.test.ts. */
export const ASSUNTOS = ["ATRASO", "FALTA", "AVARIA", "PEDIDO", "ATENDIMENTO", "SISTEMA", "OUTRO"] as const;
export type Assunto = (typeof ASSUNTOS)[number];
export const RECLAMACAO_STATUS = ["NOVA", "EM_ANALISE", "RESOLVIDA"] as const;
export type ReclamacaoStatus = (typeof RECLAMACAO_STATUS)[number];
export const NOTAS = [1, 2, 3, 4, 5] as const;
/** Quantas a mesma pessoa manda por dia: evita envio repetido sem querer. */
export const MAX_POR_DIA = 10;

const opcional = (max: number) => z.string().trim().max(max, `Texto muito longo (máximo ${max} letras).`).optional().transform((v) => v || null);

export const reclamacaoSchema = z.object({
  nota: z.coerce.number({ error: "Escolha uma nota de 1 a 5." }).int("Escolha uma nota de 1 a 5.").min(1, "Escolha uma nota de 1 a 5.").max(5, "Escolha uma nota de 1 a 5."),
  assunto: z.enum(ASSUNTOS, { error: "Escolha o assunto." }),
  baseId: opcional(60),
  /** Aceita SOL-000123 ou 123. */
  pedido: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null)
    .refine((v) => !v || /^(sol[\s-]*)?0*[1-9]\d{0,8}$/i.test(v), "Número do pedido inválido. Exemplo: SOL-000123.")
    .transform((v) => (v ? Number(v.replace(/\D/g, "")) : null)),
  texto: z.string({ error: "Conte o que aconteceu (mínimo 10 letras)." }).trim().min(10, "Conte o que aconteceu (mínimo 10 letras).").max(2000, "Texto muito longo (máximo 2000 letras)."),
  sugestao: opcional(1000),
});
export type ReclamacaoInput = z.infer<typeof reclamacaoSchema>;

export const respostaSchema = z.object({
  id: z.string().min(1),
  status: z.enum(RECLAMACAO_STATUS),
  resposta: opcional(1000),
});

/** Média com uma casa, ou null sem notas. */
export const mediaNotas = (notas: number[]) => (notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null);

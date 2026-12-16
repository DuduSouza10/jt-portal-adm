import { z } from "zod";
import { optionalText } from "@/lib/form";
import { separarAtivoSchema } from "@/modules/ativos/schemas";
import { letrasDoMotivo, MOTIVO_URGENTE_MIN } from "./rules";
import { PRAZOS_SEMANAS } from "./limites";

/** JSON num campo hidden (mesmo padrão do estoque). */
const json = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Itens inválidos." });
        return z.NEVER;
      }
    })
    .pipe(schema);

const qty = z.coerce.number({ error: "Quantidade inválida." }).int("Quantidade precisa ser inteira.");

const PRAZO_INVALIDO = "Escolha para quanto tempo são os insumos: 1 ou 2 semanas. Para mais de 2 semanas, fale com o administrador.";

export const criarSchema = z.object({
  baseId: z.string().min(1, "Escolha a base."),
  priority: z.enum(["NORMAL", "URGENTE"]).default("NORMAL"),
  notes: optionalText,
  /** S2: pessoas na base (obrigatório para base; checado no service). */
  peopleCount: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce.number({ error: "Informe um número de pessoas válido." }).int("Informe um número de pessoas válido.").min(1, "Informe um número de pessoas válido.").max(99_999, "Informe um número de pessoas válido.").optional(),
  ),
  /** S31: insumos para 1 ou 2 semanas (SPN; se é obrigatório, o service confere). */
  prazoSemanas: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ error: PRAZO_INVALIDO })
      .refine((n) => (PRAZOS_SEMANAS as readonly number[]).includes(n), PRAZO_INVALIDO)
      .optional(),
  ),
  itens: json(
    z
      .array(z.object({ produtoId: z.string().min(1, "Escolha o produto."), quantity: qty.min(1, "Quantidade mínima: 1.") }))
      .max(200, "Máximo de 200 produtos por pedido."),
  ),
  /** Itens digitados que não estão no cadastro: seguem como texto para quem aprova resolver. */
  outros: json(
    z
      .array(z.object({ nome: z.string().trim().min(2, "Informe o nome do insumo.").max(120, "Nome do insumo muito longo."), quantity: qty.min(1, "Quantidade mínima: 1.").max(999_999, "Quantidade muito alta.") }))
      .max(30, "Máximo de 30 itens fora do cadastro por pedido."),
  ).default([]),
  /** A1: ativos (notebook, PDA...) pedidos junto com os insumos. Cada unidade vira uma peça com plaqueta na separação. */
  ativos: json(
    z
      .array(z.object({ tipoId: z.string().min(1, "Escolha o ativo."), quantity: qty.min(1, "Quantidade mínima: 1.").max(20, "Máximo de 20 unidades de cada ativo por pedido.") }))
      .max(16, "Máximo de 16 tipos de ativo por pedido."),
  ).default([]),
})
  .refine((v) => v.itens.length + v.outros.length + v.ativos.length > 0, { message: "Adicione ao menos um produto.", path: ["itens"] })
  // S30: pedido urgente precisa dizer o porquê (pedido do Diogo, 2026-12-14).
  .refine((v) => v.priority !== "URGENTE" || letrasDoMotivo(v.notes) >= MOTIVO_URGENTE_MIN, {
    message: `Pedido urgente: escreva o motivo da urgência na observação (mínimo ${MOTIVO_URGENTE_MIN} letras).`,
    path: ["notes"],
  });
export type CriarInput = z.infer<typeof criarSchema>;


/** produtoId → quantidade (aprovação e separação). */
const quantidades = json(z.record(z.string(), qty.min(0, "Quantidade não pode ser negativa.")));

export const aprovarSchema = z.object({
  id: z.string().min(1),
  almoxarifadoId: z.string().min(1, "Escolha o almoxarifado que vai atender."),
  quantidades,
  note: optionalText,
});
export type AprovarInput = z.infer<typeof aprovarSchema>;

export const motivoSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(3, "Informe o motivo.").max(300),
});

export const separarSchema = z.object({
  id: z.string().min(1),
  quantidades,
  /** A2: plaqueta e foto de cada ativo do pedido. */
  ativos: json(z.array(separarAtivoSchema).max(320)).default([]),
});
export type SepararInput = z.infer<typeof separarSchema>;

export const textoSchema = z.object({
  id: z.string().min(1),
  text: optionalText,
});

export const comentarioSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().trim().max(1000).default(""),
    anexoId: z.string().optional().transform((v) => v || undefined),
  })
  .refine((v) => !!v.text || !!v.anexoId, { message: "Escreva a mensagem ou anexe uma foto ou áudio.", path: ["text"] });

export const envioSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "Bipe ou marque ao menos um pedido.").max(100, "Máximo de 100 pedidos por envio."),
  tripId: z.string().trim().min(3, "Informe o ID da viagem.").max(60),
  volumes: z.coerce.number().int().min(1).max(10_000).optional(),
  shippingNotes: optionalText,
});
export type EnvioInput = z.infer<typeof envioSchema>;

/** S21: muda a quantidade pedida de um item (sem justificativa). `produtoId` = item do cadastro; `outro` = item digitado. */
export const editarQuantidadeSchema = z
  .object({
    id: z.string().min(1),
    produtoId: z.string().min(1).optional(),
    outro: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).optional()),
    quantity: z.coerce.number({ error: "Informe a quantidade." }).int("Informe uma quantidade inteira.").min(1, "Informe uma quantidade maior que zero.").max(99_999),
  })
  .refine((v) => (v.produtoId ? 1 : 0) + (v.outro !== undefined ? 1 : 0) === 1, { message: "Item inválido.", path: ["produtoId"] });
export type EditarQuantidadeInput = z.infer<typeof editarQuantidadeSchema>;

/** S17: tira um item do pedido. `produtoId` para item do cadastro; `outro` (posição na lista) para item digitado. */
export const cancelarItemSchema = z
  .object({
    id: z.string().min(1),
    produtoId: z.string().min(1).optional(),
    outro: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).optional()),
    /** Linha de ativo do pedido (A1). */
    ativo: z.string().min(1).optional(),
    reason: z.string().trim().min(3, "Informe o motivo.").max(300),
  })
  .refine((v) => (v.produtoId ? 1 : 0) + (v.outro !== undefined ? 1 : 0) + (v.ativo ? 1 : 0) === 1, { message: "Item inválido.", path: ["produtoId"] });
export type CancelarItemInput = z.infer<typeof cancelarItemSchema>;

/** S33: quem fez o pedido exclui um item (sem motivo). Mesma identificação do item do S17. */
export const excluirItemSchema = z
  .object({
    id: z.string().min(1),
    produtoId: z.string().min(1).optional(),
    outro: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).optional()),
    ativo: z.string().min(1).optional(),
  })
  .refine((v) => (v.produtoId ? 1 : 0) + (v.outro !== undefined ? 1 : 0) + (v.ativo ? 1 : 0) === 1, { message: "Item inválido.", path: ["produtoId"] });
export type ExcluirItemInput = z.infer<typeof excluirItemSchema>;

/** S33: quem fez o pedido adiciona um item: do cadastro (`produtoId`) ou digitado fora do cadastro (`outro`). */
export const adicionarItemSchema = z
  .object({
    id: z.string().min(1),
    produtoId: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
    outro: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().min(2, "Informe o nome do insumo.").max(120, "Nome do insumo muito longo.").optional()),
    quantity: z.coerce.number({ error: "Informe a quantidade." }).int("Informe uma quantidade inteira.").min(1, "Informe uma quantidade maior que zero.").max(99_999, "Quantidade muito alta."),
  })
  .refine((v) => !!v.produtoId || !!v.outro, { message: "Escolha o produto.", path: ["produtoId"] })
  .transform((v) => (v.produtoId ? { ...v, outro: undefined } : v));
export type AdicionarItemInput = z.infer<typeof adicionarItemSchema>;

/** S25: volta o pedido para uma etapa anterior (só Admin/Dev). O motivo é opcional, mas aparece no histórico e nos avisos. */
export const voltarSchema = z.object({
  id: z.string().min(1),
  para: z.enum(["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"], { error: "Escolha a etapa." }),
  note: z.string().trim().max(300).optional().transform((v) => v || null),
});
export type VoltarInput = z.infer<typeof voltarSchema>;

/** S26: Admin/Dev passa o pedido (ainda aguardando aprovação) para o almoxarifado de outra regional atender. */
export const transferirSchema = z.object({
  id: z.string().min(1),
  almoxarifadoId: z.string().min(1, "Escolha o almoxarifado que vai atender."),
  note: z.string().trim().max(300).optional().transform((v) => v || null),
});
export type TransferirInput = z.infer<typeof transferirSchema>;

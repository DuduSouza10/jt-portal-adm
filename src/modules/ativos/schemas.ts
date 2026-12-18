import { z } from "zod";
import { optionalText } from "@/lib/form";
import { MOTIVOS } from "./importacao-rules";
import { ATIVO_ESTADOS, normalizarPlaqueta, plaquetaValida } from "./rules";

const plaqueta = z.string().transform(normalizarPlaqueta).refine(plaquetaValida, "Plaqueta inválida. Exemplo: HQ00001234.");

export const cadastrarAtivoSchema = z.object({
  plaqueta,
  tipoId: z.string().min(1, "Escolha a descrição do bem."),
  baseId: z.string().min(1, "Escolha a base."),
  estado: z.enum(["NOVO", "BOM", "REGULAR", "EM_MANUTENCAO", "SUCATA"]),
  local: optionalText,
  marca: optionalText,
  modelo: optionalText,
  serie: optionalText,
  imei: optionalText,
  notaFiscal: optionalText,
  observacao: optionalText,
  /** Cadastro de um item que estava na lista "Sem plaqueta". */
  pendenciaId: optionalText,
  fotoPlaqueta: optionalText,
  fotoAtivo: optionalText,
});
export type CadastrarAtivoInput = z.infer<typeof cadastrarAtivoSchema>;

/** A9: só os dados que a ficha deixa mudar. */
const textoFicha = optionalText.refine((v) => !v || v.length <= 300, "Texto muito longo (máximo 300 letras).");
export const editarAtivoSchema = z.object({
  id: z.string().min(1),
  estado: z.enum(ATIVO_ESTADOS),
  local: textoFicha,
  marca: textoFicha,
  modelo: textoFicha,
  serie: textoFicha,
  imei: textoFicha,
  notaFiscal: textoFicha,
  observacao: textoFicha,
  fotoPlaqueta: optionalText,
  fotoAtivo: optionalText,
});
export type EditarAtivoInput = z.infer<typeof editarAtivoSchema>;

/** Uma peça separada: qual linha do pedido, a plaqueta lida e a foto dela. */
export const separarAtivoSchema = z.object({
  linhaId: z.string().min(1),
  plaqueta,
  fotoId: z.string().min(1, "Tire a foto da plaqueta."),
  /** Quem separa confirmou que vai mandar um bem de descrição diferente da pedida. */
  confirmaTipo: z.boolean().default(false),
});
export type SepararAtivoInput = z.infer<typeof separarAtivoSchema>;

const curto = z.string().trim().max(300).nullable();
/** Fotos por linha da planilha de inventário (linhas repetidas juntam as fotos num item só). */
export const MAX_FOTOS_IMPORTACAO = 6;
const daLinha = { serie: curto, local: curto, estado: z.enum(ATIVO_ESTADOS).nullable(), observacao: curto, fotoIds: z.array(z.string().min(1)).max(MAX_FOTOS_IMPORTACAO) };

/** Um pedaço da planilha de inventário, já conferido na tela. */
export const importarAtivosSchema = z.object({
  baseId: z.string().min(1, "Escolha a base."),
  arquivo: z.string().trim().min(1).max(200),
  /** Quem a planilha diz que fez o inventário. */
  responsavel: curto.optional(),
  itens: z.array(z.object({ plaqueta, tipoId: z.string().min(1, "Escolha a descrição do bem."), mudarBase: z.boolean(), ...daLinha })).max(50),
  /** Vai só no último pedaço: a lista inteira do que ficou sem plaqueta. Null = ainda não mexe na lista. */
  pendencias: z
    .array(z.object({ nome: z.string().trim().min(1).max(200), tipoId: z.string().min(1).nullable(), motivo: z.enum(MOTIVOS), lida: curto, linha: z.number().int().min(1), ...daLinha }))
    .max(2000)
    .nullable(),
});
export type ImportarAtivosInput = z.infer<typeof importarAtivosSchema>;

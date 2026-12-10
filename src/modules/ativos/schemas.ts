import { z } from "zod";
import { optionalText } from "@/lib/form";
import { normalizarPlaqueta, plaquetaValida } from "./rules";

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
});
export type CadastrarAtivoInput = z.infer<typeof cadastrarAtivoSchema>;

/** Uma peça separada: qual linha do pedido, a plaqueta lida e a foto dela. */
export const separarAtivoSchema = z.object({
  linhaId: z.string().min(1),
  plaqueta,
  fotoId: z.string().min(1, "Tire a foto da plaqueta."),
  /** Quem separa confirmou que vai mandar um bem de descrição diferente da pedida. */
  confirmaTipo: z.boolean().default(false),
});
export type SepararAtivoInput = z.infer<typeof separarAtivoSchema>;

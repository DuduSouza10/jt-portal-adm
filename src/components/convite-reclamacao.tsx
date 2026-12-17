import { getCurrentUser } from "@/lib/auth/session";
import { mostrarConvite } from "@/modules/reclamacoes/service";
import { ConviteReclamacaoDialog } from "./convite-reclamacao-dialog";

/** E35: convite para reclamar, uma vez por pessoa. */
export async function ConviteReclamacao() {
  const user = await getCurrentUser();
  return user && (await mostrarConvite(user)) ? <ConviteReclamacaoDialog /> : null;
}

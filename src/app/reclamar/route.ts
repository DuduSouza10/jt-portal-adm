import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

/** E35: link dos comunicados. Quem não está logado passa pelo login e cai direto nas Reclamações. */
export async function GET() {
  redirect((await getCurrentUser()) ? "/reclamacoes" : "/login?next=/reclamacoes");
}

import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { suporteDoAlvo } from "@/modules/acessos/suporte.service";

/** E31: a tela da pessoa consulta aqui se há pedido de suporte esperando resposta ou acesso liberado. */
export async function GET() {
  const user = await getCurrentUser();
  // No modo suporte quem está olhando é o suporte: não mostra o pedido para ele.
  if (!user || user.suporte) return NextResponse.json({ pedido: null, ativo: null, vendo: !!user?.suporte }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(await suporteDoAlvo(user.id), { headers: { "Cache-Control": "no-store" } });
}

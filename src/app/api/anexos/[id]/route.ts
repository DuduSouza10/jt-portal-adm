import { getCurrentUser } from "@/lib/auth/session";
import { carregarAnexo } from "@/modules/anexos/service";

// Foto/áudio do chat: só para quem pode ver a conversa (S25). Some depois de 7 dias.
export async function GET(_req: Request, ctx: RouteContext<"/api/anexos/[id]">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  const a = await carregarAnexo(user, id);
  if (!a) return new Response("Anexo não encontrado ou apagado", { status: 404 });
  return new Response(Buffer.from(a.data), { headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

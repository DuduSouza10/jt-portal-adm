import { getCurrentUser } from "@/lib/auth/session";
import { lerFotoPlaqueta } from "@/modules/ativos/fotos";

export async function GET(_req: Request, ctx: RouteContext<"/api/ativos/fotos/[id]">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  const foto = await lerFotoPlaqueta(user, id);
  if (!foto) return new Response("Foto não encontrada", { status: 404 });
  return new Response(Buffer.from(foto.data), { headers: { "Content-Type": foto.mime, "Cache-Control": "private, max-age=86400" } });
}

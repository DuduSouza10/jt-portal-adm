import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getRealUser, SUPORTE_COOKIE } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { encerrarSuporte } from "@/modules/acessos/suporte.service";

/** E31: sai do modo suporte (encerra o acesso e volta para a ficha da pessoa). `?limpar=1` só apaga o cookie vencido. */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const acessoId = jar.get(SUPORTE_COOKIE)?.value;
  jar.delete(SUPORTE_COOKIE);
  if (req.nextUrl.searchParams.has("limpar")) return new NextResponse(null, { status: 204 });
  const real = await getRealUser();
  if (!real) return NextResponse.redirect(new URL("/login", req.url));
  let volta = "/";
  if (acessoId) {
    const a = await db.suporteAcesso.findUnique({ where: { id: acessoId }, select: { alvoId: true, suporteId: true } });
    if (a && a.suporteId === real.id) {
      await encerrarSuporte(real.id, acessoId);
      volta = `/admin/usuarios/${a.alvoId}`;
    }
  }
  return NextResponse.redirect(new URL(volta, req.url));
}

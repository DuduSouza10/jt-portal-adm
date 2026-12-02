import { NextResponse, type NextRequest } from "next/server";

/**
 * E31 — modo suporte é só visualização. As server actions são barradas em requireUser; aqui ficam barradas
 * as rotas de API que gravam (anexo, envio...), enquanto o cookie do modo suporte existir.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has("portal_suporte") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    return NextResponse.json({ error: "Modo suporte: só visualização. Nada foi alterado." }, { status: 403 });
  }
}

export const config = { matcher: "/api/:path*" };

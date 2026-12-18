import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { errorInfo, logger } from "@/lib/logger";
import { FOTOS_CADASTRO } from "@/modules/ativos/rules";
import { salvarFotoPlaqueta } from "@/modules/ativos/fotos";

// Foto da plaqueta na separação (A2). Rota multipart (não server action: a server action limita a 1 MB).
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Sem permissão." }, { status: 403 });
  const form = await req.formData();
  const file = form.get("arquivo");
  const tipo = FOTOS_CADASTRO.find((x) => x === form.get("tipo")) ?? null;
  if (!(file instanceof File)) return Response.json({ error: "Arquivo vazio." }, { status: 400 });
  try {
    return Response.json(await salvarFotoPlaqueta(user, file, tipo));
  } catch (e) {
    if (e instanceof DomainError) return Response.json({ error: e.message }, { status: 400 });
    logger.error("ativo.foto", errorInfo(e));
    return Response.json({ error: "Erro inesperado. Tente novamente." }, { status: 500 });
  }
}

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { errorInfo, logger } from "@/lib/logger";
import { can } from "@/lib/permissions/check";
import { FOTOS_SEPARACAO, type FotoSeparacaoTipo } from "@/modules/solicitacoes/rules";
import { MAX_PHOTO_BYTES, removerFotoSeparacao, salvarFotoSeparacao } from "@/modules/solicitacoes/service";

// S35: foto do pedido separado. É rota (e não server action) por causa do tamanho do arquivo.
async function rodar(fn: (user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) => Promise<{ solicitacaoId: string; id?: string }>) {
  const user = await getCurrentUser();
  if (!user || user.suporte || user.mustChangePassword || !can(user, "expedicao.separar")) return Response.json({ error: "Sem permissão." }, { status: 403 });
  try {
    const r = await fn(user);
    revalidatePath(`/solicitacoes/${r.solicitacaoId}`);
    return Response.json({ id: r.id ?? null });
  } catch (e) {
    if (e instanceof DomainError) return Response.json({ error: e.message }, { status: 400 });
    logger.error("separacao.foto", errorInfo(e));
    return Response.json({ error: "Erro inesperado. Tente novamente." }, { status: 500 });
  }
}

function tipoDaFoto(v: unknown): FotoSeparacaoTipo {
  const tipo = FOTOS_SEPARACAO.find((x) => x === v);
  if (!tipo) throw new DomainError("Recarregue a página e tente de novo.");
  return tipo;
}

export const POST = (req: Request) =>
  rodar(async (user) => {
    const form = await req.formData();
    const solicitacaoId = String(form.get("solicitacaoId") ?? "");
    const foto = form.get("foto");
    if (!(foto instanceof File) || !foto.size) throw new DomainError("Tire a foto do pedido separado.");
    if (foto.size > MAX_PHOTO_BYTES) throw new DomainError("Foto grande demais (máximo 3 MB).");
    const { id } = await salvarFotoSeparacao(user, solicitacaoId, tipoDaFoto(form.get("tipo")), { mime: foto.type, data: new Uint8Array(await foto.arrayBuffer()) });
    return { solicitacaoId, id };
  });

export const DELETE = (req: Request) =>
  rodar(async (user) => {
    const sp = new URL(req.url).searchParams;
    const solicitacaoId = sp.get("solicitacao") ?? "";
    await removerFotoSeparacao(user, solicitacaoId, tipoDaFoto(sp.get("tipo")));
    return { solicitacaoId };
  });

import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { montarModeloInventario } from "@/modules/ativos/modelo";
import { tiposDeAtivo } from "@/modules/ativos/queries";

/** A6: planilha modelo de inventário de ativos (.xlsx), com a lista dos tipos cadastrados. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || !can(user, "ativos.operar")) return new Response("Sem permissão", { status: 403 });
  const tipos = (await tiposDeAtivo()).map((t) => t.nome);
  return new Response(new Uint8Array(await montarModeloInventario(tipos)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modelo-inventario-ativos.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}

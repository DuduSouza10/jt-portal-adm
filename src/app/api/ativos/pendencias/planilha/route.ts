import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { getT } from "@/i18n/server";
import { fmtDate } from "@/lib/format";
import { MOTIVOS } from "@/modules/ativos/importacao-rules";
import { montarPendencias } from "@/modules/ativos/modelo";
import { listarPendencias } from "@/modules/ativos/queries";

/** A7: planilha com os ativos sem plaqueta de uma base, para mandar a ela colocar as etiquetas. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || !can(user, "ativos.operar")) return new Response("Sem permissão", { status: 403 });
  const baseId = new URL(req.url).searchParams.get("base") ?? "";
  const itens = baseId ? await listarPendencias(user, baseId) : [];
  if (!itens.length) return new Response("Nada pendente nesta base.", { status: 404 });
  const t = await getT();
  const app = (process.env.APP_URL ?? new URL(req.url).origin).replace(/\/$/, "");
  const base = itens[0].base;
  const responsaveis = [...new Set(itens.map((i) => i.responsavel).filter(Boolean))];
  const buf = await montarPendencias({
    base: `${base.code} · ${base.name}`,
    responsavel: responsaveis.join(", ") || "—",
    data: fmtDate(new Date(), t.locale),
    itens: itens.map((i) => {
      const motivo = MOTIVOS.find((m) => m === i.motivo);
      return {
        nome: i.nome,
        tipo: i.tipo?.nome ?? null,
        motivo: motivo ? t(`ativos.motivo.${motivo}`) : i.motivo,
        lida: i.lida,
        serie: i.serie,
        local: i.local,
        estado: i.estado ? t(`ativos.estado.${i.estado}`) : null,
        observacao: i.observacao,
        arquivo: i.arquivo,
        linha: i.linha,
        fotos: i.fotos.map((f) => `${app}/api/ativos/fotos/${f.id}`),
      };
    }),
  });
  const nome = `pendencias-ativos-${base.code}.xlsx`.replace(/[^\w.-]/g, "_");
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}

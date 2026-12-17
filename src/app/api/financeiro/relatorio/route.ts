import { getCurrentUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/format";
import { can } from "@/lib/permissions/check";
import { montarRelatorioFin } from "@/modules/financeiro/planilha";
import { mesValido, numeroFin, somar } from "@/modules/financeiro/rules";
import { extratoFin, resumoMes } from "@/modules/financeiro/service";

const SITUACAO = { ABERTO: "Em aberto", FECHADO: "Fechado", DESCONTADO: "Descontado" };

/** F1: relatório mensal (.xlsx) das franquias, com os dados de teste. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || !can(user, "financeiro.gerenciar")) return new Response("Sem permissão", { status: 403 });
  const mes = new URL(req.url).searchParams.get("mes");
  if (!mesValido(mes)) return new Response("Mês inválido", { status: 400 });
  const r = await resumoMes(user, mes);
  const itens = [];
  for (const f of r.franquias) {
    const e = await extratoFin(user, f.base.id, mes);
    for (const p of e?.pedidos ?? [])
      for (const i of p.itens) {
        const preco = Number(i.preco);
        const quantidade = i.enviado ?? 0;
        itens.push({ franquia: f.base.code, pedido: numeroFin(p.number), data: fmtDate(p.enviadoEm), codigo: i.codigo, insumo: i.nome, quantidade, preco, total: somar([{ preco, quantidade }]) });
      }
  }
  const resumo = r.franquias.map((f) => ({ franquia: f.base.code, nome: f.base.name, pedidos: f.pedidos, unidades: f.unidades, total: f.total, situacao: SITUACAO[f.situacao] }));
  return new Response(new Uint8Array(await montarRelatorioFin(mes, resumo, itens, r.total)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="TESTE-financeiro-franquias-${mes}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

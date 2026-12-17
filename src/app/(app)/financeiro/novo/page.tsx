import type { Metadata } from "next";
import { EmptyState } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { catalogoFin, franquiasFin, getFinConfig, usoDoLimite } from "@/modules/financeiro/service";
import { FinanceiroNav } from "../nav";
import { NovoPedidoForm } from "./novo-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.abas.novo") };
}

/** F1: a tela que a franquia veria: insumos com preço, total e aceite do desconto. Hoje só o gerente e o Dev abrem. */
export default async function NovoPedidoFinPage() {
  const user = await requirePermission("financeiro.gerenciar");
  const [t, cfg, franquias, uso] = await Promise.all([getT(), getFinConfig(), franquiasFin(user), usoDoLimite(user)]);
  const produtos = await catalogoFin(cfg.taxa);
  return (
    <div className="space-y-4">
      <FinanceiroNav current="novo" />
      {franquias.length === 0 ? (
        <EmptyState>{t("financeiro.semFranquia")}</EmptyState>
      ) : produtos.length === 0 ? (
        <EmptyState>{t("financeiro.semPreco")}</EmptyState>
      ) : (
        <Card className="max-w-4xl">
          <CardContent>
            {/* O custo não vai para o navegador: a franquia só veria o preço final. */}
            <NovoPedidoForm franquias={franquias} uso={uso} limite={cfg.limite} produtos={produtos.map((p) => ({ id: p.id, code: p.code, name: p.name, unit: p.unit, preco: p.preco }))} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

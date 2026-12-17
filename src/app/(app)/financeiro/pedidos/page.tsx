import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { numeroFin, reais, type FinStatus } from "@/modules/financeiro/rules";
import { pedidosFin, totalFin } from "@/modules/financeiro/service";
import { FinanceiroNav } from "../nav";
import { Selo } from "../selos";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.abas.pedidos") };
}

export default async function PedidosFinPage() {
  const user = await requirePermission("financeiro.gerenciar");
  const [t, pedidos] = await Promise.all([getT(), pedidosFin(user)]);
  return (
    <div className="space-y-4">
      <FinanceiroNav current="pedidos" />
      {pedidos.length === 0 ? (
        <EmptyState>{t("financeiro.semPedidos")}</EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("financeiro.col.numero")}</TableHead>
                <TableHead>{t("financeiro.col.franquia")}</TableHead>
                <TableHead>{t("financeiro.col.situacao")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.valor")}</TableHead>
                <TableHead>{t("financeiro.col.criado")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pedidos.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`/financeiro/pedidos/${p.id}`} className="font-mono font-semibold underline underline-offset-2">
                      {numeroFin(p.number)}
                    </Link>
                  </TableCell>
                  <TableCell className="font-medium">{p.base.code}</TableCell>
                  <TableCell>
                    <Selo s={p.status as FinStatus} />
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{p.status === "RECUSADO" ? "—" : reais(totalFin(p.itens))}</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{fmtDateTime(p.createdAt, t.locale)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

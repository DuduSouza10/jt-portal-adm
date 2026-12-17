import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { mesDe, mesValido, reais } from "@/modules/financeiro/rules";
import { resumoMes } from "@/modules/financeiro/service";
import { FinanceiroNav } from "./nav";
import { Selo, TrocaMes } from "./selos";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.titulo") };
}

/** F1: todas as franquias no mês, com o que consumiram e gastaram. */
export default async function FinanceiroPage(props: PageProps<"/financeiro">) {
  const user = await requirePermission("financeiro.gerenciar");
  const t = await getT();
  const sp = await props.searchParams;
  const mes = mesValido(sp.mes) ? sp.mes : mesDe(new Date());
  const r = await resumoMes(user, mes);
  const n = (v: number) => v.toLocaleString(t.locale);
  return (
    <div className="space-y-4">
      <FinanceiroNav current="resumo" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TrocaMes mes={mes} href={(m) => `/financeiro?mes=${m}`} />
        {r.franquias.length > 0 && (
          <Button asChild variant="outline">
            <a href={`/api/financeiro/relatorio?mes=${mes}`} download>
              <Download /> {t("financeiro.baixar")}
            </a>
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Numero rotulo={t("financeiro.totalDescontar")} valor={reais(r.total)} />
        <Numero rotulo={t("financeiro.comConsumo")} valor={n(r.franquias.length)} />
        <Link href="/financeiro/pedidos" className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
          <Numero rotulo={t("financeiro.aguardando")} valor={n(r.aguardando)} />
        </Link>
      </div>
      {r.franquias.length === 0 ? (
        <EmptyState>{t("financeiro.semConsumo")}</EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("financeiro.col.franquia")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.pedidos")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.unidades")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.gasto")}</TableHead>
                <TableHead>{t("financeiro.col.situacao")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.franquias.map((f) => (
                <TableRow key={f.base.id}>
                  <TableCell>
                    <span className="font-medium">{f.base.code}</span> <span className="text-muted-foreground">{f.base.name !== f.base.code && f.base.name}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{n(f.pedidos)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(f.unidades)}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{reais(f.total)}</TableCell>
                  <TableCell>
                    <Selo s={f.situacao} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link href={`/financeiro/extrato?franquia=${f.base.id}&mes=${mes}`} className="font-medium underline underline-offset-2">
                      {t("financeiro.verExtrato")}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-semibold">{t("financeiro.total")}</TableCell>
                <TableCell className="text-right tabular-nums">{n(r.franquias.reduce((s, f) => s + f.pedidos, 0))}</TableCell>
                <TableCell className="text-right tabular-nums">{n(r.franquias.reduce((s, f) => s + f.unidades, 0))}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{reais(r.total)}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        </Card>
      )}
    </div>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Card className="h-full">
      <CardContent>
        <p className="text-sm text-muted-foreground">{rotulo}</p>
        <p className="text-2xl font-semibold tabular-nums">{valor}</p>
      </CardContent>
    </Card>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { BackLink, EmptyState } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { mesDe, mesValido, numeroFin, reais, somar } from "@/modules/financeiro/rules";
import { extratoFin, totalFin } from "@/modules/financeiro/service";
import { descontarAction, fecharMesAction } from "../actions";
import { FinanceiroNav } from "../nav";
import { Selo, TrocaMes } from "../selos";
import { ImprimirButton } from "./imprimir-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.extrato.titulo") };
}

/** F1: o que será descontado da franquia no mês, envio por envio. */
export default async function ExtratoPage(props: PageProps<"/financeiro/extrato">) {
  const user = await requirePermission("financeiro.gerenciar");
  const t = await getT();
  const sp = await props.searchParams;
  const hoje = mesDe(new Date());
  const mes = mesValido(sp.mes) ? sp.mes : hoje;
  const e = typeof sp.franquia === "string" ? await extratoFin(user, sp.franquia, mes) : null;
  if (!e) notFound();
  const f = e.fechamento;
  return (
    <div className="space-y-4">
      <FinanceiroNav current="resumo" />
      <div className="print:hidden">
        <BackLink href={`/financeiro?mes=${mes}`} label={t("financeiro.abas.resumo")} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {t("financeiro.extrato.titulo")} · {e.base.code}
          </h2>
          {e.base.name !== e.base.code && <p className="text-sm text-muted-foreground">{e.base.name}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Selo s={f?.descontadoEm ? "DESCONTADO" : f ? "FECHADO" : "ABERTO"} />
          <TrocaMes mes={mes} href={(m) => `/financeiro/extrato?franquia=${e.base.id}&mes=${m}`} />
          <ImprimirButton />
        </div>
      </div>
      {e.pedidos.length === 0 ? (
        <EmptyState>{t("financeiro.semConsumo")}</EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("financeiro.col.insumo")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.enviado")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.preco")}</TableHead>
                <TableHead className="text-right">{t("financeiro.col.valor")}</TableHead>
              </TableRow>
            </TableHeader>
            {e.pedidos.map((p) => (
              <TableBody key={p.id}>
                <TableRow className="bg-muted/50">
                  <TableCell colSpan={3} className="font-medium">
                    <Link href={`/financeiro/pedidos/${p.id}`} className="font-mono underline underline-offset-2">
                      {numeroFin(p.number)}
                    </Link>{" "}
                    · {t("financeiro.extrato.enviadoEm", { data: fmtDate(p.enviadoEm, t.locale) })}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{reais(totalFin(p.itens))}</TableCell>
                </TableRow>
                {p.itens.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{i.codigo}</span> {i.nome}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {i.enviado} {i.unidade}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{reais(Number(i.preco))}</TableCell>
                    <TableCell className="text-right tabular-nums">{reais(somar([{ preco: Number(i.preco), quantidade: i.enviado ?? 0 }]))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            ))}
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3} className="font-semibold">
                  {t("financeiro.totalDescontar")}
                </TableCell>
                <TableCell className="text-right text-base font-semibold tabular-nums">{reais(e.total)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </Card>
      )}
      {f && (
        <p className="text-sm text-muted-foreground">
          {t("financeiro.extrato.fechadoEm", { data: fmtDateTime(f.fechadoEm, t.locale) })}
          {f.descontadoEm && ` · ${t("financeiro.extrato.descontadoEm", { data: fmtDateTime(f.descontadoEm, t.locale) })}`}
        </p>
      )}
      {e.pedidos.length > 0 && mes <= hoje && !f?.descontadoEm && (
        <Card className="max-w-xl print:hidden">
          <CardHeader>
            <CardTitle>{t(f ? "financeiro.extrato.descontar" : "financeiro.extrato.fechar")}</CardTitle>
            <CardDescription>{t(f ? "financeiro.extrato.descontarAjuda" : "financeiro.extrato.fecharAjuda")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm key={f ? "d" : "f"} action={f ? descontarAction : fecharMesAction} submitLabel={t(f ? "financeiro.extrato.descontar" : "financeiro.extrato.fechar")}>
              <input type="hidden" name="baseId" value={e.base.id} />
              <input type="hidden" name="mes" value={mes} />
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

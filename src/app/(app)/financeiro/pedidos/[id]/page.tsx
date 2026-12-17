import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/form-field";
import { BackLink } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { nomeMes, numeroFin, quantidadeVale, reais, somar, type FinStatus } from "@/modules/financeiro/rules";
import { pedidoFin, totalFin } from "@/modules/financeiro/service";
import { aprovarFinAction, enviarFinAction, recusarFinAction } from "../../actions";
import { FinanceiroNav } from "../../nav";
import { Selo } from "../../selos";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.abas.pedidos") };
}

export default async function PedidoFinPage(props: PageProps<"/financeiro/pedidos/[id]">) {
  const user = await requirePermission("financeiro.gerenciar");
  const [t, p] = await Promise.all([getT(), props.params.then(({ id }) => pedidoFin(user, id))]);
  if (!p) notFound();
  const status = p.status as FinStatus;
  return (
    <div className="space-y-4">
      <FinanceiroNav current="pedidos" />
      <BackLink href="/financeiro/pedidos" label={t("financeiro.abas.pedidos")} />
      <div className="space-y-1">
        <h2 className="flex flex-wrap items-center gap-3 text-xl font-semibold">
          {numeroFin(p.number)} <Selo s={status} />
        </h2>
        <p className="text-sm text-muted-foreground">
          {p.base.code} · {p.base.name} · {fmtDateTime(p.createdAt, t.locale)} · {t("financeiro.pedido.taxa", { n: Number(p.taxa).toLocaleString(t.locale) })}
        </p>
        <p className="text-sm">{t("financeiro.pedido.aceitou", { data: fmtDateTime(p.aceiteEm, t.locale) })}</p>
        {p.motivo && <p className="text-sm font-medium text-destructive">{t("financeiro.pedido.recusado", { motivo: p.motivo })}</p>}
        {p.mes && (
          <p className="text-sm font-medium">
            <Link href={`/financeiro/extrato?franquia=${p.base.id}&mes=${p.mes}`} className="underline underline-offset-2">
              {t("financeiro.pedido.cobrado", { mes: nomeMes(p.mes, t.locale) })}
            </Link>
          </p>
        )}
      </div>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("financeiro.col.insumo")}</TableHead>
              <TableHead className="text-right">{t("financeiro.col.preco")}</TableHead>
              <TableHead className="text-right">{t("financeiro.col.pedido")}</TableHead>
              <TableHead className="text-right">{t("financeiro.col.aprovado")}</TableHead>
              <TableHead className="text-right">{t("financeiro.col.enviado")}</TableHead>
              <TableHead className="text-right">{t("financeiro.col.valor")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.itens.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{i.codigo}</span> {i.nome} <span className="text-xs text-muted-foreground">({i.unidade})</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{reais(Number(i.preco))}</TableCell>
                <TableCell className="text-right tabular-nums">{i.pedido}</TableCell>
                <TableCell className="text-right tabular-nums">{i.aprovado ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{i.enviado ?? "—"}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{reais(somar([{ preco: Number(i.preco), quantidade: quantidadeVale(i) }]))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5} className="font-semibold">
                {t(status === "ENVIADO" ? "financeiro.pedido.totalCobrado" : "financeiro.total")}
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{reais(totalFin(p.itens))}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Card>

      {(status === "PENDENTE" || status === "APROVADO") && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t(status === "PENDENTE" ? "financeiro.pedido.aprovar" : "financeiro.pedido.enviar")}</CardTitle>
              <CardDescription>{t(status === "PENDENTE" ? "financeiro.pedido.aprovarAjuda" : "financeiro.pedido.enviarAjuda")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm key={status} action={status === "PENDENTE" ? aprovarFinAction : enviarFinAction} submitLabel={t(status === "PENDENTE" ? "financeiro.pedido.aprovar" : "financeiro.pedido.enviar")}>
                <input type="hidden" name="id" value={p.id} />
                {p.itens.map((i) => {
                  const max = status === "PENDENTE" ? i.pedido : (i.aprovado ?? 0);
                  return (
                    <label key={i.id} className="flex items-center justify-between gap-3 text-sm">
                      <span>
                        {i.nome} <span className="text-xs text-muted-foreground">{t("financeiro.pedido.max", { n: max })}</span>
                      </span>
                      <Input type="number" name={`q.${i.id}`} min={0} max={max} step={1} required defaultValue={max} className="w-24 text-right" />
                    </label>
                  );
                })}
              </ActionForm>
            </CardContent>
          </Card>
          {status === "PENDENTE" && (
            <Card>
              <CardHeader>
                <CardTitle>{t("financeiro.pedido.recusar")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ActionForm action={recusarFinAction} submitLabel={t("financeiro.pedido.recusar")} variant="destructive">
                  <input type="hidden" name="id" value={p.id} />
                  <Field label={t("financeiro.pedido.motivo")} htmlFor="motivo">
                    <Input id="motivo" name="motivo" required minLength={3} maxLength={300} />
                  </Field>
                </ActionForm>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

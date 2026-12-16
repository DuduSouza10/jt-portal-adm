import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ActionForm } from "@/components/action-form";
import { CheckField, Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { getT } from "@/i18n/server";
import { Combobox } from "@/components/ui/combobox";
import { UNIDADES_COMUNS } from "@/modules/produtos/schemas";
import { saveProdutoAction } from "../actions";
import { ExcluirProduto } from "./excluir-produto";
import { listAlmoxarifados, listMovimentos } from "@/modules/estoque/queries";
import { fmtDateTime } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("produtos.titulo") };
}

export default async function ProdutoEditPage(props: PageProps<"/produtos/[id]">) {
  const me = await requirePermission("produtos.editar");
  const t = await getT();
  const { id } = await props.params;
  const isNew = id === "novo";
  const produto = isNew ? null : await db.produto.findUnique({ where: { id } });
  if (!isNew && !produto) notFound();
  // P9: as últimas movimentações deste produto, nos almoxarifados que a pessoa vê (só com estoque.ver).
  const verMov = !!produto && can(me, "estoque.ver");
  const almox = verMov ? await listAlmoxarifados(me, { includeInactive: true }) : [];
  const mov = verMov && almox.length ? await listMovimentos({ baseIds: almox.map((a) => a.id), produtoId: produto!.id, page: 1, pageSize: 10 }) : null;
  const fmtDelta = (n: number) => (n > 0 ? `+${n}` : String(n));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        title={isNew ? t("produtos.novoTitulo") : `${produto!.code} · ${produto!.name}`}
        back={{ href: "/produtos", label: t("produtos.titulo") }}
      />
      <Card>
        <CardContent>
          <ActionForm action={saveProdutoAction.bind(null, produto?.id ?? null)}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t("produtos.codigo")} htmlFor="code" hint={isNew ? t("produtos.codigoDica") : t("produtos.codigoFixo")}>
                <Input id="code" name="code" defaultValue={produto?.code} required readOnly={!isNew} className="font-mono uppercase" />
              </Field>
              <Field label={t("produtos.nome")} htmlFor="name" className="sm:col-span-2">
                <Input id="name" name="name" defaultValue={produto?.name} required maxLength={200} />
              </Field>
              <Field label={t("produtos.unidade")} htmlFor="unit" hint={t("produtos.unidadeDica")}>
                <Combobox
                  id="unit"
                  name="unit"
                  allowCustom
                  required
                  maxLength={10}
                  defaultValue={produto?.unit ?? "un"}
                  options={UNIDADES_COMUNS.map((u) => ({ value: u, label: u }))}
                />
              </Field>
            </div>
            <div className="space-y-3 rounded-lg border p-4">
              <div>
                <h2 className="text-sm font-semibold">{t("produtos.limitesTitulo")}</h2>
                <p className="text-xs text-muted-foreground">{t("produtos.limitesDescricao")}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={t("produtos.limiteBase")} htmlFor="limitBase">
                  <Input id="limitBase" name="limitBase" inputMode="numeric" defaultValue={produto?.limitBase ?? ""} placeholder={t("produtos.semLimite")} />
                </Field>
                <Field label={t("produtos.limiteFranquia")} htmlFor="limitFranquia">
                  <Input id="limitFranquia" name="limitFranquia" inputMode="numeric" defaultValue={produto?.limitFranquia ?? ""} placeholder={t("produtos.semLimite")} />
                </Field>
                <Field label={t("produtos.diasBloqueio")} htmlFor="limitBlockDays" hint={t("produtos.diasDica")}>
                  <Input id="limitBlockDays" name="limitBlockDays" inputMode="numeric" defaultValue={produto?.limitBlockDays ?? 60} />
                </Field>
              </div>
            </div>
            <CheckField name="active" label={t("produtos.ativo")} defaultChecked={produto?.active ?? true} />
            <CheckField name="lacre" label={t("produtos.lacre")} defaultChecked={produto?.lacre ?? false} />
          </ActionForm>
        </CardContent>
      </Card>
      {mov && (
        <Card>
          <CardHeader>
            <CardTitle>{t("produtos.movTitulo")}</CardTitle>
            <CardDescription>{t("produtos.movDescricao")}</CardDescription>
          </CardHeader>
          <CardContent>
            {mov.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("produtos.movVazio")}</p>
            ) : (
              <ul className="divide-y">
                {mov.rows.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <a href={`/estoque/movimentacoes?lote=${m.batchId}`} className="font-medium hover:underline">
                        {t(`tiposMovimento.${m.type}`)}
                      </a>
                      <span className="text-muted-foreground"> · {m.base.code}</span>
                      <div className="text-xs text-muted-foreground">
                        {fmtDateTime(m.createdAt, t.locale)} · {m.actor?.name ?? t("comum.sistema")}
                        {(m.document || m.reason) && <> · {[m.document, m.reason].filter(Boolean).join(" · ")}</>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className={m.quantity < 0 ? "text-destructive" : m.quantity > 0 ? "text-success" : "text-muted-foreground"}>
                        {m.quantity === 0 ? t("movimentacoes.reservadoDelta", { n: fmtDelta(m.reservedDelta) }) : `${fmtDelta(m.quantity)} ${produto!.unit}`}
                      </div>
                      <div className="text-xs text-muted-foreground">{t("produtos.movSaldo", { n: m.balanceAfter })}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {mov.total > 0 && (
              <a href={`/estoque/movimentacoes?produto=${produto!.id}`} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
                {t("produtos.movVerTodas", { n: mov.total })}
              </a>
            )}
          </CardContent>
        </Card>
      )}
      {produto && can(me, "produtos.excluir") && (
        <Card>
          <CardHeader>
            <CardTitle>{t("produtos.excluirTitulo")}</CardTitle>
            <CardDescription>{t("produtos.excluirDescricao")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ExcluirProduto produto={{ id: produto.id, code: produto.code, name: produto.name }} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

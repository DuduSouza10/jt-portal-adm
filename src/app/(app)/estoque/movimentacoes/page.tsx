import { FiltroForm } from "@/components/filtro-form";
import { SelectBox } from "@/components/ui/combobox";
import type { Metadata } from "next";
import type { StockMovementType } from "@/generated/prisma/enums";
import { requirePermission } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { listAlmoxarifados, listMovimentos, PAGE_SIZE, produtoDoFiltro } from "@/modules/estoque/queries";
import { MOVEMENT_LABEL } from "@/modules/estoque/schemas";
import { periodoMovimentos } from "@/modules/estoque/rules";
import { getT } from "@/i18n/server";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Pagination, pageParam, param } from "@/components/pagination";
import { EstoqueNav } from "../nav";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("movimentacoes.tituloPagina") };
}

const fmtDelta = (n: number) => (n > 0 ? `+${n}` : n === 0 ? "—" : String(n));

export default async function MovimentacoesPage(props: PageProps<"/estoque/movimentacoes">) {
  const user = await requirePermission("estoque.ver");
  const t = await getT();
  const sp = await props.searchParams;
  const almox = await listAlmoxarifados(user, { includeInactive: true });
  const base = param(sp, "base");
  const tipoRaw = param(sp, "tipo");
  const tipo = tipoRaw in MOVEMENT_LABEL ? (tipoRaw as StockMovementType) : undefined;
  const q = param(sp, "q");
  const lote = param(sp, "lote");
  // K9: período (datas do formulário, horário de São Paulo) e o produto vindo da página do produto.
  const de = param(sp, "de");
  const ate = param(sp, "ate");
  const produto = await produtoDoFiltro(param(sp, "produto") || undefined);
  const page = pageParam(sp);
  const baseIds = base && almox.some((a) => a.id === base) ? [base] : almox.map((a) => a.id);
  const { rows, total } = await listMovimentos({ baseIds, type: tipo, q, batchId: lote || undefined, produtoId: produto?.id, ...periodoMovimentos(de, ate), page });

  return (
    <>
      <PageHeader title={t("movimentacoes.titulo")} description={t("movimentacoes.descricao")} />
      <EstoqueNav user={user} current="/estoque/movimentacoes" />
      <FiltroForm className="flex flex-wrap gap-2">
        <SelectBox name="base" defaultValue={base} className="max-w-56">
          <option value="">{t("movimentacoes.todosAlmox")}</option>
          {almox.map((a) => (
            <option key={a.id} value={a.id}>
              {a.code}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="tipo" defaultValue={tipo ?? ""} className="max-w-56">
          <option value="">{t("movimentacoes.todosTipos")}</option>
          {(Object.keys(MOVEMENT_LABEL) as StockMovementType[]).map((k) => (
            <option key={k} value={k}>
              {t(`tiposMovimento.${k}`)}
            </option>
          ))}
        </SelectBox>
        <Input name="q" defaultValue={q} placeholder={t("movimentacoes.busca")} className="max-w-xs" />
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t("movimentacoes.de")}
          <Input type="date" name="de" defaultValue={de} max={ate || undefined} className="w-40" />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t("movimentacoes.ate")}
          <Input type="date" name="ate" defaultValue={ate} min={de || undefined} className="w-40" />
        </label>
        {produto && <input type="hidden" name="produto" value={produto.id} />}
        {produto && (
          <span className="flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1 text-sm">
            {t("movimentacoes.soProduto", { produto: `${produto.code} ${produto.name}` })}
            <a href="/estoque/movimentacoes" className="text-primary hover:underline">
              {t("movimentacoes.todosProdutos")}
            </a>
          </span>
        )}
        {lote && <input type="hidden" name="lote" value={lote} />}
        {lote && (
          <Button asChild variant="ghost">
            <a href="/estoque/movimentacoes">{t("movimentacoes.verTodas")}</a>
          </Button>
        )}
      </FiltroForm>
      {rows.length === 0 ? (
        <EmptyState>{t("movimentacoes.vazio")}</EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("movimentacoes.colQuando")}</TableHead>
                <TableHead>{t("movimentacoes.colTipoAlmox")}</TableHead>
                <TableHead>{t("movimentacoes.colProduto")}</TableHead>
                <TableHead className="text-right">{t("movimentacoes.colFisico")}</TableHead>
                <TableHead className="text-right">{t("movimentacoes.colSaldo")}</TableHead>
                <TableHead>{t("movimentacoes.colDoc")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="text-muted-foreground">
                    <div className="whitespace-nowrap">{fmtDateTime(m.createdAt, t.locale)}</div>
                    <div className="text-xs">{m.actor?.name ?? t("comum.sistema")}</div>
                  </TableCell>
                  <TableCell>
                    <a href={`/estoque/movimentacoes?lote=${m.batchId}`} className="hover:underline" title={t("movimentacoes.verLote")}>
                      {t(`tiposMovimento.${m.type}`)}
                    </a>
                    <div className="text-xs text-muted-foreground">{m.base.code}</div>
                  </TableCell>
                  <TableCell className="min-w-36">
                    <span className="font-medium">{m.produto.code}</span> {m.produto.name}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <div className={m.quantity < 0 ? "text-destructive" : m.quantity > 0 ? "text-success" : ""}>{fmtDelta(m.quantity)}</div>
                    {m.reservedDelta !== 0 && (
                      <div className="text-xs text-muted-foreground">{t("movimentacoes.reservadoDelta", { n: fmtDelta(m.reservedDelta) })}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.balanceAfter}
                    {m.reservedAfter > 0 && <div className="text-xs text-muted-foreground">{t("movimentacoes.reservadoApos", { n: m.reservedAfter })}</div>}
                  </TableCell>
                  <TableCell className="min-w-36 text-muted-foreground">
                    <span className="line-clamp-2" title={[m.document, m.reason].filter(Boolean).join(" · ")}>
                      {[m.document, m.reason, m.refType === "solicitacao" ? t("movimentacoes.solicitacao", { id: m.refId ?? "" }) : null].filter(Boolean).join(" · ") || "—"}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination
        page={page}
        total={total}
        pageSize={PAGE_SIZE}
        basePath="/estoque/movimentacoes"
        params={{ base, tipo: tipo ?? undefined, q, lote, de, ate, produto: produto?.id }}
      />
    </>
  );
}

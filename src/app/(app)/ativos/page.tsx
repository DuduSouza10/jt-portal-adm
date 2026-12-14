import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileSpreadsheet, Plus, RefreshCw, TriangleAlert } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { getT } from "@/i18n/server";
import { FiltroForm } from "@/components/filtro-form";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Pagination, pageParam, param } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { contarPendencias, listarAtivos, PAGE_SIZE, tiposDeAtivo } from "@/modules/ativos/queries";
import { ATIVO_STATUS } from "@/modules/ativos/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.ativos.label") };
}

export default async function AtivosPage(props: PageProps<"/ativos">) {
  const user = await requirePermission("ativos.ver");
  const t = await getT();
  const sp = await props.searchParams;
  const q = param(sp, "q")?.trim() ?? "";
  const tipo = param(sp, "tipo") ?? "";
  const regional = param(sp, "regional") ?? "";
  const status = ATIVO_STATUS.find((s) => s === param(sp, "status"));
  const page = pageParam(sp);
  const opera = can(user, "ativos.operar");
  const [{ rows, total }, tipos, regionais, pendentes] = await Promise.all([
    listarAtivos(user, { q: q || undefined, tipoId: tipo || undefined, regionalId: regional || undefined, status, page }),
    tiposDeAtivo(),
    db.regional.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    opera ? contarPendencias(user) : 0,
  ]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.ativos.label")}
        description={t("ativos.lista.descricao", { n: total })}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user, "integracoes.gerenciar") && (
              <Button asChild variant="outline">
                <Link href="/ativos/sincronizacao">
                  <RefreshCw /> {t("ativos.sync.titulo")}
                </Link>
              </Button>
            )}
            {pendentes > 0 && (
              <Button asChild variant="outline">
                <Link href="/ativos/pendencias">
                  <TriangleAlert /> {t("ativos.pendencias.titulo")} ({pendentes})
                </Link>
              </Button>
            )}
            {opera && (
              <Button asChild variant="outline">
                <a href="/api/modelos/ativos" download>
                  <Download /> {t("ativos.importar.modelo")}
                </a>
              </Button>
            )}
            {opera && (
              <Button asChild variant="outline">
                <Link href="/ativos/importar">
                  <FileSpreadsheet /> {t("ativos.importar.titulo")}
                </Link>
              </Button>
            )}
            {opera && (
              <Button asChild>
                <Link href="/ativos/novo">
                  <Plus /> {t("ativos.novo.titulo")}
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <FiltroForm className="flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder={t("ativos.lista.buscar")} className="max-w-sm" />
        <SelectBox name="tipo" defaultValue={tipo} className="max-w-56">
          <option value="">{t("ativos.lista.todosTipos")}</option>
          {tipos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="regional" defaultValue={regional} className="max-w-56">
          <option value="">{t("usuarios.todasRegionais")}</option>
          {regionais.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} · {r.name}
            </option>
          ))}
        </SelectBox>
        <SelectBox name="status" defaultValue={status ?? ""} className="max-w-56">
          <option value="">{t("ativos.lista.todosStatus")}</option>
          {ATIVO_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`ativos.status.${s}`)}
            </option>
          ))}
        </SelectBox>
      </FiltroForm>
      {rows.length === 0 ? (
        <EmptyState>{t("ativos.lista.vazio")}</EmptyState>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("ativos.campo.plaqueta")}</TableHead>
                <TableHead>{t("ativos.campo.tipo")}</TableHead>
                <TableHead>{t("ativos.campo.base")}</TableHead>
                <TableHead>{t("ativos.campo.responsavel")}</TableHead>
                <TableHead>{t("ativos.campo.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <Link href={`/ativos/${a.id}`} className="font-mono font-semibold underline-offset-2 hover:underline">
                      {a.plaqueta}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {a.tipo.nome}
                    <span className="block text-xs text-muted-foreground">{[a.marca, a.modelo].filter(Boolean).join(" ")}</span>
                  </TableCell>
                  <TableCell>{a.base.code}</TableCell>
                  <TableCell>{a.responsavel?.name ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{t(`ativos.status.${a.status}`)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} basePath="/ativos" params={{ q, tipo, regional, status }} />
    </div>
  );
}

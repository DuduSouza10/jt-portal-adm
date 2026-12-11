import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { baseScopeWhere } from "@/lib/permissions/check";
import { getT } from "@/i18n/server";
import { PageHeader } from "@/components/page-header";
import { tiposDeAtivo } from "@/modules/ativos/queries";
import { Importador } from "./importador";

/** A gravação vai em pedaços, mas cada pedaço ainda faz várias consultas por ativo. */
export const maxDuration = 120;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ativos.importar.titulo") };
}

/** A6: planilha de inventário → ativos da base. O arquivo é lido no navegador; aqui só chegam os dados conferidos. */
export default async function ImportarAtivosPage() {
  const user = await requirePermission("ativos.operar");
  const t = await getT();
  const scope = baseScopeWhere(user);
  const [tipos, bases] = await Promise.all([
    tiposDeAtivo(),
    db.base.findMany({ where: { active: true, type: { not: "FRANQUIA" }, ...(scope && { AND: [scope] }) }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title={t("ativos.importar.titulo")} description={t("ativos.importar.descricao")} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      <Importador tipos={tipos} bases={bases} />
    </div>
  );
}

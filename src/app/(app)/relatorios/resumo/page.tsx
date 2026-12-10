import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getT } from "@/i18n/server";
import { Apresentacao } from "@/components/apresentacao";
import { PageHeader } from "@/components/page-header";
import { param } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filtroOptions } from "@/modules/relatorios/queries";
import { resumoMensal } from "@/modules/relatorios/resumo";
import { monthKeyOf } from "@/modules/relatorios/sla";
import { montarSlides } from "./slides";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.resumoMensal.label") };
}

/** S29: resumo do mês em slides prontos para a reunião, geral ou de uma regional. */
export default async function ResumoMensalPage(props: PageProps<"/relatorios/resumo">) {
  const user = await requirePermission("relatorios.ver");
  const t = await getT();
  const sp = await props.searchParams;
  const now = new Date();
  const { regionais } = await filtroOptions(user);
  // Quem só enxerga uma regional já abre nela.
  const regional = regionais.find((r) => r.id === param(sp, "regional")) ?? (regionais.length === 1 ? regionais[0] : undefined);
  const r = await resumoMensal(user, { mes: param(sp, "mes"), regionalId: regional?.id, now });
  const mesNome = new Date(`${r.key}-15T12:00:00Z`).toLocaleDateString(t.locale, { month: "long", year: "numeric" });
  const onde = regional ? regional.name : t("resumo.todas");
  const titulo = `${t("nav.resumoMensal.label")} - ${regional?.code ?? t("resumo.todas")} - ${mesNome}`;

  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.resumoMensal.label")} description={t("resumo.descricao")} back={{ href: "/relatorios", label: t("nav.relatorios.label") }} />
      <div className="flex flex-wrap items-center gap-2">
        {regionais.length > 1 &&
          [undefined, ...regionais].map((x) => (
            <Button key={x?.id ?? "todas"} asChild size="sm" variant={regional?.id === x?.id ? "default" : "outline"}>
              <Link href={`/relatorios/resumo?mes=${r.key}${x ? `&regional=${x.id}` : ""}`}>{x ? `${x.code} · ${x.name}` : t("resumo.todas")}</Link>
            </Button>
          ))}
        <form className="flex gap-2" key={`${r.key}-${regional?.id ?? ""}`}>
          {regional && <input type="hidden" name="regional" value={regional.id} />}
          <Input type="month" name="mes" defaultValue={r.key} max={monthKeyOf(now)} className="w-48" aria-label={t("relatorios.mes")} />
          <Button type="submit" variant="outline">
            {t("resumo.verMes")}
          </Button>
        </form>
      </div>
      <Apresentacao titulo={titulo} key={`${r.key}-${regional?.id ?? ""}`}>
        {montarSlides({ t, r, onde, sigla: regional?.code ?? null, mesNome, now })}
      </Apresentacao>
    </div>
  );
}

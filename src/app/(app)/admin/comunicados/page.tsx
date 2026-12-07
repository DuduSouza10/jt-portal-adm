import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/session";
import { messagingConfig } from "@/lib/feishu/send";
import { getT } from "@/i18n/server";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { resumoPorRegional } from "@/modules/comunicados/service";
import { ComunicadoForm } from "./comunicado-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.comunicados.label") };
}

export default async function ComunicadosPage() {
  await requirePermission("comunicados.enviar");
  const t = await getT();
  const regionais = await resumoPorRegional();
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.comunicados.label")} description={t("comunicados.descricao")} />
      {!messagingConfig().app && (
        <Alert variant="destructive">
          <AlertDescription>{t("comunicados.semBot")}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardContent>
          <ComunicadoForm regionais={regionais} />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2">
          <p className="text-sm font-medium">{t("comunicados.resumo")}</p>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">{t("comunicados.regional")}</th>
                <th className="py-1 text-right font-normal">{t("comunicados.colGrupos")}</th>
                <th className="py-1 text-right font-normal">{t("comunicados.colPessoas")}</th>
              </tr>
            </thead>
            <tbody>
              {regionais.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-1">
                    {r.code} · {r.name}
                  </td>
                  <td className="py-1 text-right tabular-nums">{r.grupos}</td>
                  <td className="py-1 text-right tabular-nums">{r.pessoas}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">{t("comunicados.resumoDica")}</p>
        </CardContent>
      </Card>
    </div>
  );
}

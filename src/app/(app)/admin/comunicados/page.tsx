import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/session";
import { messagingConfig } from "@/lib/feishu/send";
import { getT } from "@/i18n/server";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { historico, resumoPorRegional } from "@/modules/comunicados/service";
import { fmtDateTime } from "@/lib/format";
import { ComunicadoForm } from "./comunicado-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.comunicados.label") };
}

export default async function ComunicadosPage() {
  await requirePermission("comunicados.enviar");
  const t = await getT();
  const [regionais, enviados] = await Promise.all([resumoPorRegional(), historico()]);
  const COR = { SENT: "text-success", PENDING: "text-muted-foreground", FAILED: "text-destructive" } as const;
  const ROTULO = { SENT: t("comunicados.st_enviada"), PENDING: t("comunicados.st_fila"), FAILED: t("comunicados.st_falha") } as const;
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
        <CardContent className="space-y-3">
          <p className="text-sm font-medium">{t("comunicados.enviados")}</p>
          {enviados.length === 0 && <p className="text-sm text-muted-foreground">{t("comunicados.nenhum")}</p>}
          {enviados.map((c) => (
            <details key={c.id} className="rounded-lg border p-3">
              <summary className="cursor-pointer list-none space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{c.titulo}</span>
                  <span className="text-xs text-muted-foreground">
                    {fmtDateTime(c.quando)} · {c.quem}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-3 text-xs">
                  <span className="text-success">{t("comunicados.nEnviadas", { n: c.enviadas })}</span>
                  {c.naFila > 0 && <span className="text-muted-foreground">{t("comunicados.nFila", { n: c.naFila })}</span>}
                  {c.falhas > 0 && <span className="text-destructive">{t("comunicados.nFalhas", { n: c.falhas })}</span>}
                  <span className="text-primary underline">{t("comunicados.verQuem")}</span>
                </div>
              </summary>
              {c.texto && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{c.texto}</p>}
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {c.destinatarios.map((d, i) => (
                    <tr key={i} className="border-t align-top">
                      <td className="py-1">
                        {d.nome}
                        {d.tipo === "grupo" && <span className="ml-1 text-xs text-muted-foreground">({t("comunicados.grupo")})</span>}
                      </td>
                      <td className="py-1 text-xs text-muted-foreground">{d.detalhe}</td>
                      <td className={`py-1 text-right text-xs ${COR[d.status]}`} title={d.erro ?? undefined}>
                        {ROTULO[d.status]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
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

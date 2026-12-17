import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { minhasReclamacoes } from "@/modules/reclamacoes/service";
import { formatNumber } from "@/modules/solicitacoes/rules";
import type { Assunto, ReclamacaoStatus } from "@/modules/reclamacoes/rules";
import { ReclamacaoForm } from "./reclamacao-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("nav.reclamacoes.label") };
}

/** E35: todo mundo que entra no sistema pode reclamar aqui e acompanhar a resposta. */
export default async function ReclamacoesPage() {
  const user = await requireUser();
  const [t, minhas] = await Promise.all([getT(), minhasReclamacoes(user)]);
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.reclamacoes.label")} description={t("reclamacoes.descricao")} />
      <Card>
        <CardContent>
          <ReclamacaoForm bases={user.bases.map((b) => ({ id: b.id, code: b.code, name: b.name }))} />
        </CardContent>
      </Card>
      {minhas.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("reclamacoes.minhas")}</h2>
          {minhas.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{t(`reclamacoes.a_${r.assunto as Assunto}`)}</span>
                  <Badge variant={r.status === "RESOLVIDA" ? "secondary" : "outline"}>{t(`reclamacoes.st_${r.status as ReclamacaoStatus}`)}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {[fmtDateTime(r.createdAt, t.locale), r.base?.code, r.pedidoNumero && formatNumber(r.pedidoNumero)].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <p className="text-sm break-words whitespace-pre-wrap">{r.texto}</p>
                {r.resposta && (
                  <div className="rounded-lg bg-muted p-3 text-sm">
                    <p className="text-xs text-muted-foreground">{t("reclamacoes.respostaDe", { nome: r.respondidaPor ?? "" })}</p>
                    <p className="break-words whitespace-pre-wrap">{r.resposta}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}

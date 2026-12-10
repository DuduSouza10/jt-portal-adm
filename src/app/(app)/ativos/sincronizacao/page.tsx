import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";

import { MudancaFeishu } from "../mudanca-feishu";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ativos.sync.titulo") };
}

/** O que iria para o Feishu Base da matriz. Simulação: nada é enviado. */
export default async function SincronizacaoPage() {
  await requirePermission("integracoes.gerenciar");
  const t = await getT();
  const linhas = await db.feishuSyncAtivo.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { ativo: { select: { id: true, plaqueta: true, tipo: { select: { nome: true } } } } } });
  return (
    <div className="space-y-4">
      <PageHeader title={t("ativos.sync.titulo")} description={t("ativos.sync.descricao")} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      <Alert className="max-w-3xl border-warning/40 bg-warning/5">
        <AlertDescription className="text-foreground">{t("ativos.sync.simulacao")}</AlertDescription>
      </Alert>
      {linhas.length === 0 && <EmptyState>{t("ativos.sync.vazio")}</EmptyState>}
      <div className="max-w-3xl space-y-3">
        {linhas.map((l) => (
          <Card key={l.id}>
            <CardContent className="space-y-2">
              <p className="text-sm">
                <Link href={`/ativos/${l.ativo.id}`} className="font-mono font-semibold underline-offset-2 hover:underline">
                  {l.ativo.plaqueta}
                </Link>{" "}
                {l.ativo.tipo.nome} <span className="text-muted-foreground">· {fmtDateTime(l.createdAt, t.locale)}</span>
              </p>
              <MudancaFeishu campos={l.campos} pendencias={l.pendencias} />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

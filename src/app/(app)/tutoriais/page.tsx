import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getT } from "@/i18n/server";
import { EmptyState, PageHeader } from "@/components/page-header";
import { TutorialVideo } from "@/components/tutorial-video";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { videosPara } from "@/modules/tutoriais/service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("tutoriais.titulo") };
}

/** E34: os vídeos de ajuda que servem para o acesso de quem está logado. */
export default async function TutoriaisPage() {
  const user = await requireUser();
  const [t, videos] = await Promise.all([getT(), videosPara(user)]);
  return (
    <div className="space-y-4">
      <PageHeader title={t("tutoriais.titulo")} description={t("tutoriais.descricao")} />
      {videos.length === 0 ? (
        <EmptyState>{t("tutoriais.vazio")}</EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((v) => (
            <Card key={v.key}>
              <CardHeader>
                <CardTitle>{t(`tutoriais.assunto.${v.key}`)}</CardTitle>
                <CardDescription>{t(`tutoriais.sobre.${v.key}`)}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto">
                <TutorialVideo id={v.id} titulo={t(`tutoriais.assunto.${v.key}`)} className="w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

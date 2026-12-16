import { getT } from "@/i18n/server";
import type { TutorialKey } from "@/modules/tutoriais/rules";
import { getVideos } from "@/modules/tutoriais/service";
import { TutorialVideo } from "./tutorial-video";

/** E34: "Ver como funciona" de um assunto. Sem vídeo cadastrado, não mostra nada. */
export async function TutorialBotao({ assunto, className }: { assunto: TutorialKey; className?: string }) {
  const [t, videos] = await Promise.all([getT(), getVideos()]);
  const id = videos[assunto];
  return id ? <TutorialVideo id={id} titulo={t(`tutoriais.assunto.${assunto}`)} className={className} /> : null;
}

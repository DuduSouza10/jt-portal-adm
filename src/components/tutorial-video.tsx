"use client";

import { CirclePlay } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import { linkDoVideo } from "@/modules/tutoriais/rules";

/** E34: botão que abre o vídeo por cima da tela. O player só é criado depois do clique e some ao fechar. */
export function TutorialVideo({ id, titulo, className }: { id: string; titulo: string; className?: string }) {
  const t = useT();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className={className}>
          <CirclePlay /> {t("tutoriais.botao")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl" overlayClassName="bg-black/50">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            {t("tutoriais.naoAbriu")}{" "}
            <a href={linkDoVideo(id)} target="_blank" rel="noreferrer" className="font-medium underline">
              {t("tutoriais.abrirYoutube")}
            </a>
          </DialogDescription>
        </DialogHeader>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`}
          title={titulo}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="aspect-video w-full rounded-lg bg-black"
        />
      </DialogContent>
    </Dialog>
  );
}

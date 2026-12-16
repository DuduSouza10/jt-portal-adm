"use client";

import { useState } from "react";
import { Download, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/client";

/** Foto do envio: miniatura que abre ampliada, com Baixar, X e Esc. */
export function FotoEnvio({ id, alt, arquivo, rota = "/api/fotos-envio" }: { id: string; alt: string; arquivo: string; rota?: "/api/fotos-envio" | "/api/ativos/fotos" | "/api/fotos-separacao" }) {
  const t = useT();
  const [aberta, setAberta] = useState(false);
  const src = `${rota}/${id}`;
  const botao = "grid size-10 place-items-center rounded-full bg-black/70 text-white hover:bg-black/90";
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className="block w-full cursor-zoom-in" aria-label={t("chat.ampliar")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} loading="lazy" className="aspect-[4/3] w-full bg-muted object-cover" />
      </button>
      <Dialog open={aberta} onOpenChange={setAberta}>
        <DialogContent className="flex max-h-[95dvh] w-auto max-w-[95vw] items-center justify-center border-0 bg-transparent p-0 shadow-none sm:max-w-[95vw]" showCloseButton={false}>
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="max-h-[90dvh] max-w-[95vw] rounded-lg object-contain" />
          <div className="absolute top-2 right-2 flex gap-2">
            <a href={src} download={arquivo} className={botao} aria-label={t("fotosEnvios.baixar")} title={t("fotosEnvios.baixar")}>
              <Download className="size-5" />
            </a>
            <DialogClose className={botao} aria-label={t("chat.fechar")}>
              <X className="size-5" />
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

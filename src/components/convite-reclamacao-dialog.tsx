"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { dispensarConviteAction } from "@/app/(app)/reclamacoes/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/client";

/** Qualquer resposta (ou fechar) guarda que a pessoa já viu: o convite não volta, e a aba continua no menu. */
export function ConviteReclamacaoDialog() {
  const t = useT();
  const router = useRouter();
  const path = usePathname();
  const [estado, setEstado] = useState<"espera" | "aberto" | "fechado">("espera");

  // Espera os outros avisos da entrada ("Seu pedido chegou?") fecharem, para não abrir um por cima do outro.
  useEffect(() => {
    if (estado !== "espera") return;
    const id = setInterval(() => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setEstado("aberto");
    }, 1000);
    return () => clearInterval(id);
  }, [estado]);

  function responder(ir: boolean) {
    setEstado("fechado");
    // Se falhar (sem internet), o convite só aparece de novo na próxima entrada.
    dispensarConviteAction().catch(() => {});
    if (ir) router.push("/reclamacoes");
  }

  if (path.startsWith("/reclamacoes")) return null;
  return (
    <Dialog open={estado === "aberto"} onOpenChange={(o) => !o && responder(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reclamacoes.conviteTitulo")}</DialogTitle>
          <DialogDescription>{t("reclamacoes.conviteTexto")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => responder(false)}>
            {t("reclamacoes.conviteNao")}
          </Button>
          <Button onClick={() => responder(true)}>{t("reclamacoes.conviteSim")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

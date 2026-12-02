"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { confirmarBaseAction } from "@/app/(app)/informar-base-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useServerMessage, useT } from "@/i18n/client";

/** E29: pergunta se a base cadastrada está certa. Não dá para fechar sem responder; a resposta errada vai para as Dúvidas. */
export function ConfirmarBaseDialog({ bases }: { bases: string }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const [aberto, setAberto] = useState(true);
  const [errada, setErrada] = useState(false);
  const [correta, setCorreta] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function responder(certa: boolean) {
    setEnviando(true);
    setErro(null);
    const f = new FormData();
    f.set("correta", correta);
    const r = await confirmarBaseAction(certa, {}, f);
    setEnviando(false);
    if (r.error) return setErro(r.error);
    setAberto(false);
    if (!certa) router.push("?duvidas=1");
    router.refresh();
  }

  return (
    <Dialog open={aberto}>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("confirmarBase.titulo")}</DialogTitle>
          <DialogDescription>{t("confirmarBase.texto")}</DialogDescription>
        </DialogHeader>
        <p className="rounded-lg border bg-muted/50 px-3 py-2 text-lg font-semibold">{bases}</p>
        {errada && (
          <div className="space-y-1.5">
            <Label htmlFor="correta">{t("confirmarBase.qual")}</Label>
            <Input id="correta" value={correta} onChange={(e) => setCorreta(e.target.value)} placeholder={t("confirmarBase.qualPh")} autoFocus />
            <p className="text-xs text-muted-foreground">{t("confirmarBase.qualAjuda")}</p>
          </div>
        )}
        {erro && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertDescription>{tm(erro)}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {errada ? (
            <>
              <Button variant="outline" onClick={() => setErrada(false)} disabled={enviando}>
                {t("confirmarBase.voltar")}
              </Button>
              <Button onClick={() => responder(false)} disabled={enviando}>
                {t("confirmarBase.enviar")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setErrada(true)} disabled={enviando}>
                {t("confirmarBase.nao")}
              </Button>
              <Button onClick={() => responder(true)} disabled={enviando}>
                {t("confirmarBase.sim")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

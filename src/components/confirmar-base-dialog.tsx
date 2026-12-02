"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { confirmarBaseAction } from "@/app/(app)/informar-base-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { useServerMessage, useT } from "@/i18n/client";

/** E29: pergunta se a base cadastrada está certa. Não dá para fechar sem responder. Base errada: a pessoa escolhe a certa (ou digita uma nova) e o sistema troca sozinho. */
export function ConfirmarBaseDialog({ bases, opcoes }: { bases: string; opcoes: { value: string; label: string }[] }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const [aberto, setAberto] = useState(true);
  const [errada, setErrada] = useState(false);
  const [baseId, setBaseId] = useState("");
  const [nova, setNova] = useState("");
  const [busca, setBusca] = useState("");
  // Lista dentro do próprio aviso: um menu suspenso abriria atrás da janela (que bloqueia o resto da tela).
  const termo = busca.trim().toLowerCase();
  const achadas = termo ? opcoes.filter((o) => o.label.toLowerCase().includes(termo)).slice(0, 50) : [];
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function responder(certa: boolean) {
    setEnviando(true);
    setErro(null);
    const f = new FormData();
    f.set("baseId", baseId);
    f.set("nova", nova);
    const r = await confirmarBaseAction(certa, {}, f);
    setEnviando(false);
    if (r.error) return setErro(r.error);
    setAberto(false);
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
            <Label>{t("confirmarBase.qual")}</Label>
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("confirmarBase.escolha")} aria-label={t("confirmarBase.qual")} autoFocus />
            {achadas.length > 0 && (
              <ul className="max-h-44 overflow-y-auto rounded-lg border" role="listbox">
                {achadas.map((o) => (
                  <li key={o.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={baseId === o.value}
                      onClick={() => { setBaseId(o.value); setNova(""); }}
                      className={cn("w-full px-3 py-1.5 text-left text-sm hover:bg-muted", baseId === o.value && "bg-primary text-primary-foreground hover:bg-primary")}
                    >
                      {o.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {termo && achadas.length === 0 && <p className="text-xs text-muted-foreground">{t("confirmarBase.nenhuma")}</p>}
            <Label htmlFor="nova" className="pt-2">{t("confirmarBase.naoTem")}</Label>
            <Input id="nova" value={nova} onChange={(e) => { setNova(e.target.value); if (e.target.value) setBaseId(""); }} placeholder={t("confirmarBase.qualPh")} />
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

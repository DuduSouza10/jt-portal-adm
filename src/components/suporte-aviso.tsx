"use client";

import { useCallback, useEffect, useState } from "react";
import { Headset } from "lucide-react";
import { encerrarSuporteAction, responderSuporteAction } from "@/app/(app)/suporte-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServerMessage, useT } from "@/i18n/client";
import { fmtDateTime } from "@/lib/format";

type Estado = { pedido: { id: string; nome: string } | null; ativo: { id: string; nome: string; expiraEm: string } | null };

/**
 * E31 — lado da pessoa: confere de tempos em tempos se o suporte pediu para ver o sistema dela.
 * Mostra o pedido (liberar/recusar) e, enquanto o acesso vale, uma faixa com "Encerrar".
 */
export function SuporteAviso() {
  const t = useT();
  const tm = useServerMessage();
  const [estado, setEstado] = useState<Estado>({ pedido: null, ativo: null });
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const consultar = useCallback(async () => {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    try {
      const r = await fetch("/api/suporte/estado", { cache: "no-store" });
      if (!r.ok) return;
      const novo = (await r.json()) as Estado & { vendo?: boolean };
      // Entrou no modo suporte por outra aba: esta ainda mostra o menu da conta de quem entrou. Recarrega por inteiro.
      if (novo.vendo) window.location.reload();
      else setEstado(novo);
    } catch {}
  }, []);

  useEffect(() => {
    const primeira = setTimeout(consultar, 0);
    const id = setInterval(consultar, 15_000);
    document.addEventListener("visibilitychange", consultar);
    return () => {
      clearTimeout(primeira);
      clearInterval(id);
      document.removeEventListener("visibilitychange", consultar);
    };
  }, [consultar]);

  async function responder(liberar: boolean) {
    if (!estado.pedido) return;
    setEnviando(true);
    setErro(null);
    const r = await responderSuporteAction(estado.pedido.id, liberar);
    setEnviando(false);
    if (r.error) setErro(r.error);
    await consultar();
  }

  async function encerrar() {
    if (!estado.ativo) return;
    await encerrarSuporteAction(estado.ativo.id);
    await consultar();
  }

  const hora = (iso: string) => fmtDateTime(iso, t.locale).split(" ").slice(1).join(" ");
  return (
    <>
      {estado.ativo && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex flex-wrap items-center justify-center gap-3 border-t bg-primary px-4 py-2 text-sm text-primary-foreground print:hidden">
          <Headset className="size-4" />
          <span>{t("suporte.ativoAlvo", { nome: estado.ativo.nome, hora: hora(estado.ativo.expiraEm) })}</span>
          <Button size="sm" variant="secondary" onClick={encerrar}>
            {t("suporte.encerrar")}
          </Button>
        </div>
      )}
      <Dialog open={!!estado.pedido}>
        <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Headset className="size-5 text-primary" /> {t("suporte.pedidoTitulo")}
            </DialogTitle>
            <DialogDescription>{t("suporte.pedidoTexto", { nome: estado.pedido?.nome ?? "" })}</DialogDescription>
          </DialogHeader>
          {erro && <p className="text-sm text-destructive">{tm(erro)}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => responder(false)} disabled={enviando}>
              {t("suporte.recusar")}
            </Button>
            <Button onClick={() => responder(true)} disabled={enviando}>
              {t("suporte.liberar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

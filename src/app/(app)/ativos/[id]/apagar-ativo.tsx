"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useKeepForm } from "@/components/use-keep-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServerMessage, useT } from "@/i18n/client";
import { apagarAtivoAction } from "../actions";

/** Apagar um ativo cadastrado por engano. Pede para digitar a plaqueta: o botão fica longe de um clique sem querer. */
export function ApagarAtivo({ ativo }: { ativo: { id: string; plaqueta: string; tipo: string } }) {
  const t = useT();
  const tm = useServerMessage();
  const [aberto, setAberto] = useState(false);
  const [digitada, setDigitada] = useState("");
  const apagar = useKeepForm(apagarAtivoAction.bind(null, ativo.id), {});
  const confere = digitada.trim().toUpperCase() === ativo.plaqueta;
  return (
    <>
      <Button type="button" variant="destructive" onClick={() => setAberto(true)}>
        <Trash2 /> {t("ativos.apagar.botao")}
      </Button>
      <Dialog
        open={aberto}
        onOpenChange={(v) => {
          setAberto(v);
          setDigitada("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("ativos.apagar.confirmaTitulo", { plaqueta: ativo.plaqueta })}</DialogTitle>
            <DialogDescription>{t("ativos.apagar.confirmaTexto", { tipo: ativo.tipo })}</DialogDescription>
          </DialogHeader>
          <label className="space-y-1 text-sm">
            <span>{t("ativos.apagar.digite", { plaqueta: ativo.plaqueta })}</span>
            <Input value={digitada} onChange={(e) => setDigitada(e.target.value)} autoComplete="off" className="font-mono uppercase" aria-label={t("ativos.apagar.digite", { plaqueta: ativo.plaqueta })} />
          </label>
          {apagar.state.error && <p className="text-sm text-destructive">{tm(apagar.state.error)}</p>}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t("ativos.apagar.cancelar")}
              </Button>
            </DialogClose>
            <form {...apagar.formProps}>
              <Button type="submit" variant="destructive" disabled={!confere || apagar.pending}>
                <Trash2 /> {t("ativos.apagar.confirmar")}
              </Button>
            </form>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

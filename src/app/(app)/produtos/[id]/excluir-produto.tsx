"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useKeepForm } from "@/components/use-keep-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServerMessage, useT } from "@/i18n/client";
import { deleteProdutoAction } from "../actions";

/** Excluir o produto de vez, com confirmação (P8). Só funciona para produto sem histórico. */
export function ExcluirProduto({ produto }: { produto: { id: string; code: string; name: string } }) {
  const t = useT();
  const tm = useServerMessage();
  const [aberto, setAberto] = useState(false);
  const excluir = useKeepForm(deleteProdutoAction.bind(null, produto.id), {});
  return (
    <>
      <Button type="button" variant="destructive" onClick={() => setAberto(true)}>
        <Trash2 /> {t("produtos.excluir")}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("produtos.excluirConfirmaTitulo", { code: produto.code })}</DialogTitle>
            <DialogDescription>{t("produtos.excluirConfirmaTexto", { nome: produto.name })}</DialogDescription>
          </DialogHeader>
          {excluir.state.error && <p className="text-sm text-destructive">{tm(excluir.state.error)}</p>}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">{t("produtos.excluirCancelar")}</Button>
            </DialogClose>
            <form {...excluir.formProps}>
              <Button type="submit" variant="destructive" disabled={excluir.pending}>
                <Trash2 /> {t("produtos.excluirConfirmar")}
              </Button>
            </form>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

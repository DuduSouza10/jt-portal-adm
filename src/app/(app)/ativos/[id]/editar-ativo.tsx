"use client";

import { useState } from "react";
import { Pencil, X } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AtivoCampos, type DadosAtivo } from "@/components/ativo-campos";
import { Field } from "@/components/form-field";
import { FotosAtivo } from "@/components/fotos-ativo";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { editarAtivoAction } from "../actions";

/** A9: os dados da ficha, com o botão Editar. `children` é a ficha em modo de leitura. */
export function EditarAtivo({ id, dados, children }: { id: string; dados: DadosAtivo; children: React.ReactNode }) {
  const t = useT();
  const [editando, setEditando] = useState(false);
  return (
    <div className="space-y-4">
      {children}
      {editando ? (
        <div className="space-y-4 border-t pt-4">
          <p className="text-sm text-muted-foreground">{t("ativos.editar.ajuda")}</p>
          <ActionForm action={editarAtivoAction}>
            <input type="hidden" name="id" value={id} />
            <Field label={t("ativos.fotos.novas")} hint={t("ativos.fotos.novasDica")}>
              <FotosAtivo obrigatorias={false} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <AtivoCampos dados={dados} prefixo="ed-" />
            </div>
          </ActionForm>
          <Button type="button" variant="ghost" onClick={() => setEditando(false)}>
            <X /> {t("ativos.editar.fechar")}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={() => setEditando(true)}>
          <Pencil /> {t("ativos.editar.botao")}
        </Button>
      )}
    </div>
  );
}

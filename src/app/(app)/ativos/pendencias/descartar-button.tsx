"use client";

import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { descartarPendenciaAction } from "../actions";

export function DescartarButton({ id, nome }: { id: string; nome: string }) {
  const t = useT();
  const [pending, start] = useTransition();
  const titulo = t("ativos.pendencias.descartar", { nome });
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      disabled={pending}
      aria-label={titulo}
      title={titulo}
      onClick={() => {
        if (window.confirm(t("ativos.pendencias.confirmar", { nome })))
          start(async () => {
            await descartarPendenciaAction(id);
          });
      }}
    >
      <Trash2 />
    </Button>
  );
}

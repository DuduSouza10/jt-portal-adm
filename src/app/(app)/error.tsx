"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/** Erro que nenhuma tela tratou: no lugar do "This page couldn't load" do navegador, em inglês. */
export default function ErroDaTela({ error }: { error: unknown }) {
  const t = useT();
  useEffect(() => console.error(error), [error]);
  return (
    <div className="mx-auto max-w-md space-y-3 py-16 text-center">
      <h1 className="text-xl font-semibold">{t("erroTela.titulo")}</h1>
      <p className="text-sm text-muted-foreground">{t("erroTela.texto")}</p>
      <Button type="button" onClick={() => window.location.reload()}>
        {t("erroTela.atualizar")}
      </Button>
    </div>
  );
}

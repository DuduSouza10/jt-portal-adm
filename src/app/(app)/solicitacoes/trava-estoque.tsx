"use client";

import { useTransition } from "react";
import { Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { alternarTravaEstoqueAction } from "./actions";

/**
 * Liga e desliga a trava de estoque dos pedidos (S11) num clique, sem ir até Configurações (pedido do Diogo, 2026-12-14):
 * em dia de muitos pedidos, libera para todo mundo e confere o estoque depois.
 */
export function TravaEstoqueBotao({ ligada }: { ligada: boolean }) {
  const t = useT();
  const [pendente, start] = useTransition();
  return (
    <Button
      type="button"
      variant={ligada ? "outline" : "destructive"}
      disabled={pendente}
      title={t(ligada ? "solicitacoes.trava.desligarDica" : "solicitacoes.trava.ligarDica")}
      onClick={() => {
        if (!window.confirm(t(ligada ? "solicitacoes.trava.confirmaDesligar" : "solicitacoes.trava.confirmaLigar"))) return;
        start(async () => {
          await alternarTravaEstoqueAction(!ligada);
        });
      }}
    >
      {ligada ? <Lock /> : <LockOpen />} {t(ligada ? "solicitacoes.trava.ligada" : "solicitacoes.trava.desligada")}
    </Button>
  );
}

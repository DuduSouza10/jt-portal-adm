"use client";

import { useTransition } from "react";
import { Infinity as Ilimitado, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { alternarTravaEstoqueAction } from "./actions";

/**
 * Liga e desliga o "estoque ilimitado" (a trava de estoque S11 desligada) de UMA regional, num clique (pedido do Diogo, 2026-12-14):
 * em dia de muitos pedidos, libera a regional e confere o estoque depois. As outras regionais não mudam.
 */
export function TravaEstoqueBotao({ regional, ligada }: { regional: { id: string; code: string }; ligada: boolean }) {
  const t = useT();
  const [pendente, start] = useTransition();
  const r = { r: regional.code };
  return (
    <Button
      type="button"
      variant={ligada ? "outline" : "destructive"}
      disabled={pendente}
      title={t(ligada ? "solicitacoes.trava.desligarDica" : "solicitacoes.trava.ligarDica", r)}
      onClick={() => {
        if (!window.confirm(t(ligada ? "solicitacoes.trava.confirmaDesligar" : "solicitacoes.trava.confirmaLigar", r))) return;
        start(async () => {
          await alternarTravaEstoqueAction(regional.id, !ligada);
        });
      }}
    >
      {ligada ? <Lock /> : <Ilimitado />} {t(ligada ? "solicitacoes.trava.ligada" : "solicitacoes.trava.desligada", r)}
    </Button>
  );
}

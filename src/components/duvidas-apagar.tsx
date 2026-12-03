"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { apagarDuvidaAction } from "@/app/(app)/admin/duvidas/actions";
import { useServerMessage, useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

/** Lixeira de uma mensagem das dúvidas (pede confirmação). `onApagou`: o balão recarrega a conversa; sem ele, atualiza a página. */
export function ApagarMensagem({ id, onApagou, className }: { id: string; onApagou?: () => void; className?: string }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const [apagando, setApagando] = useState(false);
  return (
    <button
      type="button"
      disabled={apagando}
      title={t("chat.apagar")}
      aria-label={t("chat.apagar")}
      className={cn("rounded p-0.5 opacity-60 hover:opacity-100 disabled:opacity-30", className)}
      onClick={async () => {
        if (!confirm(t("chat.apagarConfirma"))) return;
        setApagando(true);
        const r = await apagarDuvidaAction(id);
        setApagando(false);
        if (r.error) return alert(tm(r.error));
        if (onApagou) onApagou();
        else router.refresh();
      }}
    >
      <Trash2 className="size-3.5" />
    </button>
  );
}

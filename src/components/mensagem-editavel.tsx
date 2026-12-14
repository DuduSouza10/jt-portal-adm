"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import type { FormState } from "@/lib/action-result";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useServerMessage, useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Texto de uma mensagem de chat. Quem escreveu pode corrigir (lápis) e fica "(editada)". Usado no chat do pedido e no de
 * dúvidas. `onSalvou`: o balão recarrega a conversa; sem ele, atualiza a página.
 */
export function MensagemEditavel({
  id,
  texto,
  editada,
  podeEditar,
  acao,
  onSalvou,
  className,
}: {
  id: string;
  texto: string | null;
  editada: boolean;
  podeEditar: boolean;
  acao: (id: string, texto: string) => Promise<FormState>;
  onSalvou?: () => void;
  className?: string;
}) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(texto ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function salvar() {
    setSalvando(true);
    setErro("");
    const r = await acao(id, rascunho);
    setSalvando(false);
    if (r.error) return setErro(tm(r.error));
    setEditando(false);
    if (onSalvou) onSalvou();
    else router.refresh();
  }

  if (editando)
    return (
      <div className="space-y-1.5 pt-1">
        <Textarea
          value={rascunho}
          onChange={(e) => setRascunho(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditando(false);
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void salvar();
            }
          }}
          maxLength={1000}
          autoFocus
          rows={2}
          aria-label={t("chat.editar")}
          className="min-h-0 bg-background text-sm text-foreground"
        />
        {erro && <p className="text-xs font-medium">{erro}</p>}
        <div className="flex justify-end gap-1.5">
          <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setEditando(false)}>
            {t("chat.cancelar")}
          </Button>
          <Button type="button" size="sm" variant="secondary" className="h-7" disabled={salvando} onClick={() => void salvar()}>
            {t("chat.salvar")}
          </Button>
        </div>
      </div>
    );

  return (
    <>
      {texto && <p className={cn("whitespace-pre-wrap", className)}>{texto}</p>}
      {(editada || podeEditar) && (
        <p className="flex items-center justify-end gap-1 text-[11px] opacity-75">
          {editada && <span>{t("chat.editada")}</span>}
          {podeEditar && (
            <button
              type="button"
              title={t("chat.editar")}
              aria-label={t("chat.editar")}
              className="rounded p-0.5 opacity-80 hover:opacity-100"
              onClick={() => {
                setRascunho(texto ?? "");
                setEditando(true);
              }}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
        </p>
      )}
    </>
  );
}

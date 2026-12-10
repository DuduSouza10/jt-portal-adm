"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Mic, Send, Smile, Square, X } from "lucide-react";
import { useKeepForm } from "@/components/use-keep-form";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useServerMessage, useT } from "@/i18n/client";
import type { FormState } from "@/lib/action-result";

/** Emojis mais usados na operação (o teclado do celular também funciona normalmente). */
const EMOJIS = ["😀", "😂", "😊", "😍", "🙏", "👍", "👎", "👏", "🙌", "💪", "🤝", "👀", "😅", "😢", "😡", "🤔", "😴", "🎉", "✅", "❌", "⚠️", "❗", "❓", "⏰", "📦", "🚚", "📷", "📝", "🔥", "❤️", "💯", "👋"];

type Anexo = { id: string; tipo: "foto" | "audio"; url: string };

/**
 * Caixa de mensagem do chat (pedido e dúvidas, S25): Enter envia, Shift+Enter pula linha; foto (escolhida
 * ou colada com Ctrl+V) e áudio (gravado no navegador). O anexo sobe antes (rota /api/anexos) e a mensagem leva só o id dele.
 */
export function ChatComposer({
  action,
  hidden = {},
  name = "text",
  placeholder,
  onSent,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  hidden?: Record<string, string>;
  name?: string;
  placeholder?: string;
  /** Chamado quando a mensagem foi gravada (ex.: o balão recarrega a conversa). */
  onSent?: () => void;
}) {
  const t = useT();
  const tm = useServerMessage();
  const { state, pending, formProps } = useKeepForm(action, {});
  const [texto, setTexto] = useState("");
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [subindo, setSubindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);

  // Põe o emoji onde está o cursor (ou no fim) e volta o foco para a caixa.
  function inserirEmoji(e: string) {
    const el = caixa.current;
    const ini = el?.selectionStart ?? texto.length;
    const fim = el?.selectionEnd ?? texto.length;
    setTexto(texto.slice(0, ini) + e + texto.slice(fim));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(ini + e.length, ini + e.length);
    });
  }
  const rec = useRef<MediaRecorder | null>(null);
  const { ref: formRef, onSubmit: enviar } = formProps;
  useEffect(() => {
    if (state.ok) onSent?.();
  }, [state, onSent]);

  async function subir(blob: Blob, nome: string) {
    setSubindo(true);
    setErro(null);
    try {
      const fd = new FormData();
      fd.append("arquivo", new File([blob], nome, { type: blob.type }));
      const r = await fetch("/api/anexos", { method: "POST", body: fd });
      const j = (await r.json()) as { id?: string; tipo?: "foto" | "audio"; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? "Erro inesperado. Tente novamente.");
      setAnexo({ id: j.id, tipo: j.tipo!, url: URL.createObjectURL(blob) });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro inesperado. Tente novamente.");
    } finally {
      setSubindo(false);
    }
  }

  async function gravar() {
    if (gravando) {
      rec.current?.stop();
      return;
    }
    setErro(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const partes: Blob[] = [];
      r.ondataavailable = (e) => partes.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setGravando(false);
        const blob = new Blob(partes, { type: r.mimeType.split(";")[0] || "audio/webm" });
        if (blob.size) void subir(blob, "audio");
      };
      rec.current = r;
      r.start();
      setGravando(true);
    } catch {
      setErro(t("chat.semMicrofone"));
    }
  }

  const vazio = !texto.trim() && !anexo;
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        enviar(e);
        // Mandou: limpa a caixa e o anexo (o texto vai pelo FormData já montado).
        setTimeout(() => (setTexto(""), setAnexo(null)), 0);
      }}
      className="space-y-2"
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="anexoId" value={anexo?.id ?? ""} />
      <Textarea
        ref={caixa}
        name={name}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={2}
        maxLength={1000}
        placeholder={placeholder}
        onPaste={(e) => {
          // Colou uma imagem (print, foto copiada): vira o anexo, como se tivesse escolhido o arquivo.
          const img = [...e.clipboardData.items].find((i) => i.kind === "file" && /^image\/(jpeg|png|webp)$/.test(i.type))?.getAsFile();
          if (!img || subindo || gravando) return;
          e.preventDefault();
          void subir(img, img.name || `imagem.${img.type.split("/")[1]}`);
        }}
        onKeyDown={(e) => {
          // Enter envia; Shift+Enter pula linha.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!vazio && !pending && !subindo) formRef.current?.requestSubmit();
          }
        }}
      />
      {anexo && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2">
          {anexo.tipo === "foto" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={anexo.url} alt="" className="h-16 rounded-md object-cover" />
          ) : (
            <audio src={anexo.url} controls className="h-9 max-w-full flex-1" />
          )}
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => setAnexo(null)} aria-label={t("chat.removerAnexo")}>
            <X />
          </Button>
        </div>
      )}
      {(erro || state.error) && <p className="text-xs text-destructive">{tm(erro ?? state.error!)}</p>}
      <div className="flex items-center gap-1">
        <div className="relative">
          <Button type="button" variant="ghost" size="icon" onClick={() => setEmojis((v) => !v)} title={t("chat.emoji")} aria-expanded={emojis}>
            <Smile />
          </Button>
          {emojis && (
            <div className="absolute bottom-11 left-0 z-50 grid w-64 grid-cols-8 gap-0.5 rounded-xl border bg-popover p-2 shadow-xl">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  className="grid size-7 place-items-center rounded-md text-lg hover:bg-muted"
                  onClick={() => {
                    inserirEmoji(e);
                    setEmojis(false);
                  }}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" title={t("chat.foto")}>
          <ImagePlus className="size-5" />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={subindo || gravando}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void subir(f, f.name);
              e.target.value = "";
            }}
          />
        </label>
        <Button type="button" variant={gravando ? "destructive" : "ghost"} size="icon" onClick={gravar} disabled={subindo} title={gravando ? t("chat.parar") : t("chat.audio")}>
          {gravando ? <Square /> : <Mic />}
        </Button>
        {gravando && <span className="text-xs text-destructive">{t("chat.gravando")}</span>}
        {subindo && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        <Button type="submit" size="sm" className="ml-auto" disabled={vazio || pending || subindo || gravando}>
          <Send /> {t("chat.enviar")}
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">{t("chat.dica")}</p>
    </form>
  );
}

/** Foto ou áudio dentro do balão da mensagem (ou "apagado" depois de 7 dias). A foto abre ampliada numa janela com X (e Esc). */
export function ChatAnexo({ id, tipo, apagado }: { id: string | null; tipo: string | null; apagado: string }) {
  const t = useT();
  const [aberta, setAberta] = useState(false);
  if (!tipo) return null;
  if (!id) return <p className="text-xs italic opacity-75">{apagado}</p>;
  const src = `/api/anexos/${id}`;
  return tipo === "foto" ? (
    <>
      <button type="button" onClick={() => setAberta(true)} className="mt-1 block cursor-zoom-in" aria-label={t("chat.ampliar")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" className="max-h-60 rounded-lg" />
      </button>
      <Dialog open={aberta} onOpenChange={setAberta}>
        <DialogContent className="flex max-h-[95dvh] w-auto max-w-[95vw] items-center justify-center border-0 bg-transparent p-0 shadow-none sm:max-w-[95vw]" showCloseButton={false}>
          <DialogTitle className="sr-only">{t("chat.foto")}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="max-h-[90dvh] max-w-[95vw] rounded-lg object-contain" />
          <DialogClose className="absolute top-2 right-2 grid size-10 place-items-center rounded-full bg-black/70 text-white hover:bg-black/90" aria-label={t("chat.fechar")}>
            <X className="size-5" />
          </DialogClose>
        </DialogContent>
      </Dialog>
    </>
  ) : (
    <audio src={src} controls preload="none" className="mt-1 h-9 max-w-full" />
  );
}

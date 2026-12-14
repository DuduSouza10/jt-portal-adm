"use client";

import { ChatAnexo, ChatComposer } from "@/components/chat-composer";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MessageCircleQuestion, X } from "lucide-react";
import { AtivarAvisos } from "@/components/duvidas-avisos";
import { ApagarMensagem } from "@/components/duvidas-apagar";
import { TextoComLinks } from "@/components/texto-com-links";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { editarDuvidaAction, enviarDuvidaAction, minhaConversaAction } from "@/app/(app)/admin/duvidas/actions";
import { MensagemEditavel } from "@/components/mensagem-editavel";

type Msg = Awaited<ReturnType<typeof minhaConversaAction>>[number];

/** Balão de dúvidas (E15), no canto da tela em todas as páginas: conversa do usuário com a equipe do portal. */
export function DuvidasBalao() {
  const t = useT();
  const params = useSearchParams();
  const [aberto, setAberto] = useState(params.get("duvidas") === "1");
  // ?duvidas=1 abre o balão, também quando chega depois que a página já abriu (ex.: aviso de base errada, E29).
  const pedeAbrir = params.get("duvidas") === "1";
  const [visto, setVisto] = useState(pedeAbrir);
  if (pedeAbrir !== visto) {
    setVisto(pedeAbrir);
    if (pedeAbrir) setAberto(true);
  }
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  const carregar = useCallback(() => {
    minhaConversaAction().then(setMsgs).catch(() => setMsgs([]));
  }, []);
  // Abriu: carrega a conversa (depois de mandar, o ChatComposer chama carregar de novo).
  useEffect(() => {
    if (aberto) carregar();
  }, [aberto, carregar]);
  // Chaves de propósito: no Chrome novo scrollIntoView devolve uma Promise, e efeito que devolve algo derruba a página.
  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3 print:hidden sm:right-6 sm:bottom-6">
      {aberto && (
        <div className="flex max-h-[min(560px,calc(100dvh-7rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl">
          <div className="flex items-start justify-between gap-2 border-b p-4">
            <div>
              <p className="font-semibold">{t("duvidas.titulo")}</p>
              <p className="text-xs text-muted-foreground">{t("duvidas.ajuda")}</p>
              <AtivarAvisos className="mt-2" />
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setAberto(false)} aria-label="Fechar">
              <X />
            </Button>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-4">
            {msgs?.length === 0 && <p className="text-center text-sm text-muted-foreground">{t("duvidas.vazio")}</p>}
            {msgs?.map((m) => (
              <div key={m.id} className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm", m.daEquipe ? "bg-muted" : "ml-auto bg-primary text-primary-foreground")}>
                <p className="flex items-center justify-between gap-2 text-[11px] font-medium opacity-75">
                  <span>{m.bot ? t("duvidas.assistente") : m.daEquipe ? `${t("duvidas.equipe")}${m.autor ? ` · ${m.autor}` : ""}` : t("duvidas.voce")}</span>
                  {m.minha && !m.apagada && <ApagarMensagem id={m.id} onApagou={carregar} />}
                </p>
                {m.apagada ? (
                  <p className="italic opacity-75">{t("chat.msgApagada")}</p>
                ) : (
                  <>
                    {m.bot ? (
                      m.texto && <p className="whitespace-pre-wrap"><TextoComLinks texto={m.texto} /></p>
                    ) : (
                      <MensagemEditavel id={m.id} texto={m.texto} editada={m.editada} podeEditar={m.minha} acao={editarDuvidaAction} onSalvou={carregar} />
                    )}
                    <ChatAnexo id={m.anexoId} tipo={m.anexoTipo} apagado={t("chat.apagado")} />
                  </>
                )}
              </div>
            ))}
            <div ref={fim} />
          </div>
          <div className="border-t p-3">
            <ChatComposer action={enviarDuvidaAction} name="texto" placeholder={t("duvidas.placeholder")} onSent={carregar} />
          </div>
        </div>
      )}
      <Button size="lg" className="h-12 rounded-full shadow-lg" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <MessageCircleQuestion className="size-5" />
        <span className="hidden sm:inline">{t("duvidas.balao")}</span>
      </Button>
    </div>
  );
}

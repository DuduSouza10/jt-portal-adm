"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Headset } from "lucide-react";
import { encerrarSuporteAction, entrarSuporteAction, pedirSuporteAction } from "@/app/(app)/suporte-actions";
import { AutoAtualizar } from "@/components/auto-atualizar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useServerMessage, useT } from "@/i18n/client";
import { fmtDateTime } from "@/lib/format";

type Ultimo = { id: string; status: "PEDIDO" | "LIBERADO" | "RECUSADO" | "ENCERRADO"; aberto: boolean; expiraEm: string | null } | null;

/** E31 — na ficha do usuário: pedir para ver o sistema como ele, acompanhar a resposta e entrar. */
export function SuporteCard({ alvoId, nome, ultimo }: { alvoId: string; nome: string; ultimo: Ultimo }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function rodar(fn: () => Promise<{ error?: string }>) {
    setEnviando(true);
    setErro(null);
    const r = await fn();
    setEnviando(false);
    if (r?.error) setErro(r.error);
    router.refresh();
  }

  const esperando = ultimo?.status === "PEDIDO" && ultimo.aberto;
  const liberado = ultimo?.status === "LIBERADO" && ultimo.aberto;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Headset className="size-5" /> {t("suporte.cardTitulo")}
        </CardTitle>
        <CardDescription>{t("suporte.cardTexto")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {esperando && (
          <>
            <AutoAtualizar segundos={4} />
            <p className="text-sm text-muted-foreground">{t("suporte.aguardando")}</p>
          </>
        )}
        {ultimo?.status === "RECUSADO" && <p className="text-sm text-destructive">{t("suporte.recusado")}</p>}
        {liberado && <p className="text-sm text-success">{t("suporte.liberadoAte", { hora: fmtDateTime(ultimo.expiraEm, t.locale).split(" ").slice(1).join(" ") })}</p>}
        {erro && <p className="text-sm text-destructive">{tm(erro)}</p>}
        <div className="flex flex-wrap gap-2">
          {liberado ? (
            <>
              <Button onClick={() => rodar(() => entrarSuporteAction(ultimo.id))} disabled={enviando}>
                <Eye /> {t("suporte.entrar", { nome })}
              </Button>
              <Button variant="outline" onClick={() => rodar(() => encerrarSuporteAction(ultimo.id))} disabled={enviando}>
                {t("suporte.encerrar")}
              </Button>
            </>
          ) : (
            <Button variant={esperando ? "outline" : "default"} onClick={() => rodar(() => pedirSuporteAction(alvoId))} disabled={enviando}>
              <Headset /> {t("suporte.pedir")}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

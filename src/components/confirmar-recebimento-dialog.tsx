"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { receberAction } from "@/app/(app)/solicitacoes/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServerMessage, useT } from "@/i18n/client";

export type PedidoEnviado = { id: string; numero: string; base: string; enviadoEm: string; fotoId: string | null; itens: string[]; mais: number };

/** Guarda, neste aparelho, o dia em que a pessoa disse "ainda não" e de quais pedidos. Amanhã a pergunta volta. */
const CHAVE = "recebimento-ainda-nao";
const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const ler = () => {
  try {
    return localStorage.getItem(CHAVE) ?? "";
  } catch {
    return "";
  }
};
const semAviso = () => () => {};

export function ConfirmarRecebimentoDialog({ pedidos }: { pedidos: PedidoEnviado[] }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const guardado = useSyncExternalStore(semAviso, ler, () => null); // null no servidor: só abre no navegador
  const [adiados, setAdiados] = useState<string[]>([]);
  const [confirmados, setConfirmados] = useState<string[]>([]);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const [dia, ids = ""] = (guardado ?? "").split("|");
  const jaAdiados = dia === hoje() ? ids.split(",") : [];
  const visiveis = pedidos.filter((p) => ![...jaAdiados, ...adiados, ...confirmados].includes(p.id));

  function adiar() {
    const novos = visiveis.map((p) => p.id);
    try {
      localStorage.setItem(CHAVE, `${hoje()}|${[...jaAdiados, ...adiados, ...novos].filter(Boolean).join(",")}`);
    } catch {
      // Sem armazenamento: vale até recarregar a página.
    }
    setAdiados((a) => [...a, ...novos]);
  }

  async function confirmar(id: string) {
    setEnviando(id);
    setErro(null);
    const f = new FormData();
    f.set("id", id);
    const r = await receberAction({}, f);
    setEnviando(null);
    if (r.error) return setErro(r.error);
    setConfirmados((c) => [...c, id]);
    router.refresh();
  }

  if (guardado === null) return null;
  return (
    <Dialog open={visiveis.length > 0} onOpenChange={(aberto) => !aberto && !enviando && adiar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck className="size-5 text-primary" /> {t("confirmarRecebimento.titulo")}
          </DialogTitle>
          <DialogDescription>{t("confirmarRecebimento.texto")}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3">
          {visiveis.map((p) => (
            <li key={p.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex gap-3">
                {p.fotoId && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/fotos-envio/${p.fotoId}`} alt={t("fotosEnvios.alt", { pedidos: p.numero })} className="size-24 shrink-0 rounded-md border object-cover" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold">
                    <span className="font-mono">{p.numero}</span> · {p.base}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("confirmarRecebimento.enviadoEm", { data: p.enviadoEm })}</p>
                  <ul className="pt-1 text-xs">
                    {p.itens.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                    {p.mais > 0 && <li className="text-muted-foreground">{t("confirmarRecebimento.mais", { n: p.mais })}</li>}
                  </ul>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/solicitacoes/${p.id}`} onClick={adiar} className="text-xs underline">
                  {t("confirmarRecebimento.verPedido")}
                </Link>
                <Button size="sm" onClick={() => void confirmar(p.id)} disabled={!!enviando}>
                  {enviando === p.id ? t("comum.salvando") : t("confirmarRecebimento.chegou")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {erro && <p className="text-sm font-medium text-destructive">{tm(erro)}</p>}
        <DialogFooter className="items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("confirmarRecebimento.aindaNaoDica")}</span>
          <Button variant="outline" onClick={adiar} disabled={!!enviando}>
            {t("confirmarRecebimento.aindaNao")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

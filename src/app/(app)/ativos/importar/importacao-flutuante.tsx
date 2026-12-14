"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckCircle2, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { mudarImportacao, useImportacao } from "./importacao-store";

/** A6: balão da importação de ativos em segundo plano, em qualquer tela do sistema. */
export function ImportacaoFlutuante() {
  const t = useT();
  const pathname = usePathname();
  const { progresso, aviso } = useImportacao();
  const ocupado = !!progresso;

  // Fechar ou recarregar a aba no meio interrompe: o navegador pede confirmação.
  useEffect(() => {
    if (!ocupado) return;
    const segurar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", segurar);
    return () => window.removeEventListener("beforeunload", segurar);
  }, [ocupado]);

  if (pathname === "/ativos/importar" || (!ocupado && !aviso)) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 z-40 flex max-w-[min(26rem,calc(100vw-2rem))] items-center gap-3 rounded-xl border bg-background/95 p-3 text-sm shadow-lg backdrop-blur print:hidden lg:left-[268px]">
      {ocupado ? <LoaderCircle className="size-5 shrink-0 animate-spin text-primary" /> : <CheckCircle2 className="size-5 shrink-0 text-success" />}
      <div className="min-w-0">
        <p className="font-medium">{t(ocupado ? "ativos.importar.flutuante.andando" : `ativos.importar.flutuante.${aviso!}`)}</p>
        {ocupado && <p className="truncate text-xs text-muted-foreground">{progresso}</p>}
      </div>
      <Link href="/ativos/importar" className="shrink-0 font-medium text-primary underline">
        {t("ativos.importar.flutuante.ver")}
      </Link>
      {!ocupado && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("ativos.importar.flutuante.fechar")} onClick={() => mudarImportacao({ aviso: null })}>
          <X />
        </Button>
      )}
    </div>
  );
}

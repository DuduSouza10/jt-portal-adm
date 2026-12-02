"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** E31: depois de tentar gravar no modo suporte, a tela volta com ?suporte=bloqueado; mostra o aviso. */
export function SuporteBloqueado({ texto }: { texto: string }) {
  const sp = useSearchParams();
  if (sp.get("suporte") !== "bloqueado") return null;
  return <span className="w-full text-center text-xs font-semibold sm:w-auto">⚠ {texto}</span>;
}

/** E31: apaga o cookie do modo suporte que não vale mais. */
export function SuporteLimpar() {
  const router = useRouter();
  useEffect(() => {
    void fetch("/suporte/sair?limpar=1").then(() => router.refresh());
  }, [router]);
  return null;
}

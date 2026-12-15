"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** E31: depois de tentar gravar no modo suporte, a tela volta com ?suporte=bloqueado; mostra o aviso. */
export function SuporteBloqueado({ texto }: { texto: string }) {
  const sp = useSearchParams();
  if (sp.get("suporte") !== "bloqueado") return null;
  return (
    <p role="alert" className="fixed top-20 left-1/2 z-50 -translate-x-1/2 rounded-lg border-2 border-white bg-destructive px-6 py-3 text-base font-semibold text-white shadow-xl">
      ⚠ {texto}
    </p>
  );
}

/** E31: confere se o acesso ainda vale. Acabou (encerrado, vencido ou saiu em outra aba): sai do modo suporte na hora. */
export function SuporteVigia() {
  useEffect(() => {
    const conferir = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const r = await fetch("/api/suporte/estado", { cache: "no-store" });
        // Página inteira de propósito: a troca de tela do app manteria a faixa e o menu da pessoa.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (r.ok && !((await r.json()) as { vendo?: boolean }).vendo) window.location.assign("/suporte/sair");
      } catch {}
    };
    const id = setInterval(conferir, 10_000);
    document.addEventListener("visibilitychange", conferir);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", conferir);
    };
  }, []);
  return null;
}

/** E31: apaga o cookie do modo suporte que não vale mais. */
export function SuporteLimpar() {
  const router = useRouter();
  useEffect(() => {
    void fetch("/suporte/sair?limpar=1").then(() => router.refresh());
  }, [router]);
  return null;
}

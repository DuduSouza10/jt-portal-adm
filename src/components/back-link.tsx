"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";

const CHAVE = "sd:navegou";

/**
 * Marca que a pessoa já andou dentro do portal nesta aba. Assim o Voltar sabe que a página anterior é do portal
 * (com filtros, busca e página) e pode usar o histórico do navegador. Fica no layout do app.
 */
export function RastreioNavegacao() {
  const pathname = usePathname();
  useEffect(() => {
    const primeira = sessionStorage.getItem("sd:inicio");
    if (!primeira) sessionStorage.setItem("sd:inicio", pathname);
    else if (primeira !== pathname) sessionStorage.setItem(CHAVE, "1");
  }, [pathname]);
  return null;
}

/**
 * Voltar: volta para a página anterior do portal como ela estava (filtros, busca, aba, página).
 * Se a pessoa abriu este link direto (sem página anterior no portal), vai para `href`.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        if (sessionStorage.getItem(CHAVE) && window.history.length > 1) {
          e.preventDefault();
          router.back();
        }
      }}
      className="inline-flex items-center gap-1 rounded-md text-[13px] text-muted-foreground transition-colors hover:text-foreground print:hidden"
    >
      <ArrowLeft className="size-4" /> {label}
    </Link>
  );
}

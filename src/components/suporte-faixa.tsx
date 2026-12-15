import { cookies } from "next/headers";
import { Eye } from "lucide-react";
import { getCurrentUser, SUPORTE_COOKIE } from "@/lib/auth/session";
import { getT } from "@/i18n/server";
import { fmtDateTime } from "@/lib/format";
import { SuporteAviso } from "./suporte-aviso";
import { SuporteBloqueado, SuporteLimpar, SuporteVigia } from "./suporte-faixa-client";

/**
 * E31 — no topo da tela. Suporte vendo como alguém: faixa fixa avisando e o botão de sair.
 * Pessoa comum: o aviso de pedido de suporte (e a faixa enquanto o acesso dela está liberado).
 */
export async function SuporteFaixa() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (!user.suporte) {
    // Cookie do modo suporte sobrando (a pessoa encerrou ou venceu): apaga, para não travar o que grava.
    const sobrou = (await cookies()).has(SUPORTE_COOKIE);
    return (
      <>
        {sobrou && <SuporteLimpar />}
        <SuporteAviso />
      </>
    );
  }
  const t = await getT();
  const hora = fmtDateTime(user.suporte.expiraEm, t.locale).split(" ").slice(1).join(" ");
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 bg-destructive px-4 py-2 text-sm font-medium text-white print:hidden">
      <Eye className="size-4" />
      <span>{t("suporte.faixa", { nome: user.name, hora })}</span>
      <a href="/suporte/sair" className="rounded-md bg-white/20 px-2.5 py-1 font-semibold hover:bg-white/30">
        {t("suporte.sair")}
      </a>
      <SuporteVigia />
      <SuporteBloqueado texto={t("suporte.bloqueado")} />
    </div>
  );
}

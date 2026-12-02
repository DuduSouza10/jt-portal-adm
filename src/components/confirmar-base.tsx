import { getCurrentUser } from "@/lib/auth/session";
import { basesParaInformar, precisaConfirmarBase } from "@/modules/acessos/informar-base.service";
import { ConfirmarBaseDialog } from "./confirmar-base-dialog";

/** E29: aviso "Sua base está certa?" para quem ainda não respondeu (fica até a pessoa responder). */
export async function ConfirmarBase() {
  const user = await getCurrentUser();
  if (!user || user.suporte || !(await precisaConfirmarBase(user))) return null;
  const opcoes = (await basesParaInformar("BASE")).filter((b) => !user.bases.some((u) => u.id === b.id));
  return <ConfirmarBaseDialog bases={user.bases.map((b) => `${b.code} · ${b.name}`).join(", ")} opcoes={opcoes.map((b) => ({ value: b.id, label: `${b.code} · ${b.name}` }))} />;
}

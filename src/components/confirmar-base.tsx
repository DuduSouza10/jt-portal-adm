import { getCurrentUser } from "@/lib/auth/session";
import { precisaConfirmarBase } from "@/modules/acessos/informar-base.service";
import { ConfirmarBaseDialog } from "./confirmar-base-dialog";

/** E29: aviso "Sua base está certa?" para quem ainda não respondeu (fica até a pessoa responder). */
export async function ConfirmarBase() {
  const user = await getCurrentUser();
  if (!user || !(await precisaConfirmarBase(user))) return null;
  return <ConfirmarBaseDialog bases={user.bases.map((b) => `${b.code} · ${b.name}`).join(", ")} />;
}

import { redirect } from "next/navigation";

/** S24: franquia não pede insumos; a aba antiga leva para Solicitar lacres. */
export default function FranquiasInsumosPage() {
  redirect("/franquias/lacres");
}

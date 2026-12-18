"use client";

import { useState } from "react";
import { CameraScanButton } from "@/components/camera-scanner";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { numeroDaNota } from "@/modules/ativos/rules";

/** Nº de série, IMEI e NF (pedido do Diogo, 2026-12-18): o código é longo e costuma vir em código de barras. */

export function CampoComCamera({ id, name, defaultValue }: { id: string; name: string; defaultValue?: string | null }) {
  const t = useT();
  const [v, setV] = useState(defaultValue ?? "");
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        name={name}
        maxLength={300}
        autoComplete="off"
        value={v}
        onChange={(e) => setV(e.target.value)}
        // O leitor físico termina com Enter: não envia o formulário pela metade.
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        className="font-mono"
      />
      <CameraScanButton title={t("camera.titulo")} onResult={(x) => setV(name === "notaFiscal" ? numeroDaNota(x) : x.trim())} compacto />
    </div>
  );
}

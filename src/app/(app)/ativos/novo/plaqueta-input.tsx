"use client";

import { useState } from "react";
import { CameraScanButton } from "@/components/camera-scanner";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";

export function PlaquetaInput() {
  const t = useT();
  const [v, setV] = useState("");
  return (
    <div className="flex gap-2">
      <Input
        id="plaqueta"
        name="plaqueta"
        required
        value={v}
        onChange={(e) => setV(e.target.value)}
        // O leitor físico termina com Enter: não envia o formulário pela metade.
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        placeholder="HQ00001234"
        autoComplete="off"
        autoCapitalize="characters"
        className="h-11 max-w-72 font-mono uppercase"
      />
      <CameraScanButton title={t("ativos.separar.escanear")} onResult={setV} />
    </div>
  );
}

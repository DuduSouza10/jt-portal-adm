"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

export function ImprimirButton() {
  const t = useT();
  return (
    <Button type="button" variant="outline" className="print:hidden" onClick={() => window.print()}>
      <Printer /> {t("financeiro.extrato.imprimir")}
    </Button>
  );
}

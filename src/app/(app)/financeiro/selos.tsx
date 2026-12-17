import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getT } from "@/i18n/server";
import { mesMais, nomeMes, type FinSituacao, type FinStatus } from "@/modules/financeiro/rules";

const COR: Record<FinStatus | FinSituacao, string> = {
  PENDENTE: "border-warning/50 bg-warning/10 text-warning",
  APROVADO: "border-primary/40 bg-accent text-accent-foreground",
  ENVIADO: "border-success/40 bg-success/10 text-success",
  RECUSADO: "border-destructive/40 bg-destructive/10 text-destructive",
  ABERTO: "border-warning/50 bg-warning/10 text-warning",
  FECHADO: "border-border bg-muted text-foreground",
  DESCONTADO: "border-success/40 bg-success/10 text-success",
};

export async function Selo({ s }: { s: FinStatus | FinSituacao }) {
  const t = await getT();
  return (
    <Badge variant="outline" className={COR[s]}>
      {t(`financeiro.selo.${s}`)}
    </Badge>
  );
}

/** Mês à mostra, com anterior e próximo. `href` recebe o mês e devolve o endereço. */
export async function TrocaMes({ mes, href }: { mes: string; href: (mes: string) => string }) {
  const t = await getT();
  return (
    <div className="flex items-center gap-1">
      <Button asChild variant="outline" size="icon" className="print:hidden">
        <Link href={href(mesMais(mes, -1))} aria-label={t("financeiro.mesAnterior")}>
          <ChevronLeft />
        </Link>
      </Button>
      <span className="min-w-40 text-center font-semibold first-letter:uppercase">{nomeMes(mes, t.locale)}</span>
      <Button asChild variant="outline" size="icon" className="print:hidden">
        <Link href={href(mesMais(mes, 1))} aria-label={t("financeiro.proximoMes")}>
          <ChevronRight />
        </Link>
      </Button>
    </div>
  );
}

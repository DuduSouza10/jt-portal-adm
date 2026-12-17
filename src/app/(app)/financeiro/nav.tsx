import Link from "next/link";
import { ClipboardList, FlaskConical, PieChart, Settings, ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getT } from "@/i18n/server";
import { cn } from "@/lib/utils";

/** F1: cabeçalho, aviso de teste (sempre à mostra) e as abas do financeiro das franquias. */
export async function FinanceiroNav({ current }: { current: "resumo" | "novo" | "pedidos" | "config" }) {
  const t = await getT();
  const abas = [
    { key: "resumo", href: "/financeiro", icon: PieChart },
    { key: "novo", href: "/financeiro/novo", icon: ShoppingCart },
    { key: "pedidos", href: "/financeiro/pedidos", icon: ClipboardList },
    { key: "config", href: "/financeiro/configuracoes", icon: Settings },
  ] as const;
  return (
    <>
      <div className="print:hidden">
        <PageHeader title={t("financeiro.titulo")} description={t("financeiro.descricao")} />
      </div>
      <Alert className="border-warning/50 bg-warning/5">
        <FlaskConical className="text-warning" />
        <AlertDescription className="font-medium text-foreground">{t("financeiro.teste")}</AlertDescription>
      </Alert>
      <nav className="flex gap-1 overflow-x-auto border-b print:hidden" aria-label={t("financeiro.titulo")}>
        {abas.map((a) => (
          <Link
            key={a.key}
            href={a.href}
            aria-current={a.key === current ? "page" : undefined}
            className={cn(
              "relative flex h-10 items-center gap-2 px-3 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
              a.key === current && "text-foreground after:absolute after:inset-x-2.5 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
            )}
          >
            <a.icon className="size-4" aria-hidden />
            {t(`financeiro.abas.${a.key}`)}
          </Link>
        ))}
      </nav>
    </>
  );
}

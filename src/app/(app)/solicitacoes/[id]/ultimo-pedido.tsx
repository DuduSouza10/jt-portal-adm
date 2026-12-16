import Link from "next/link";
import { History } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { diasEntre, PEDIDO_RECENTE_DIAS } from "@/modules/solicitacoes/limites";
import type { pedidosAnteriores } from "@/modules/solicitacoes/queries";
import { formatNumber, type OutroItem } from "@/modules/solicitacoes/rules";
import { PriorityBadge, StatusBadge } from "../badges";

/** S34: para quem aprova: quando a base pediu pela última vez, o quê, e os pedidos anteriores. */
type Anteriores = Awaited<ReturnType<typeof pedidosAnteriores>>;

export async function UltimoPedido({ pedidos, outrasBases, pessoa, criadoEm }: { pedidos: Anteriores["ultimos"]; outrasBases: Anteriores["outrasBases"]; pessoa: string; criadoEm: Date }) {
  const t = await getT();
  const [ultimo, ...outros] = pedidos;
  const ha = (d: Date) => {
    const n = diasEntre(d, criadoEm);
    return n === 0 ? t("solicitacoes.ultimo.mesmoDia") : n === 1 ? t("solicitacoes.ultimo.umDia") : t("solicitacoes.ultimo.dias", { n });
  };
  const ehRecente = (d?: Date) => !!d && diasEntre(d, criadoEm) <= PEDIDO_RECENTE_DIAS;
  const recente = ehRecente(ultimo?.createdAt) || ehRecente(outrasBases[0]?.createdAt);
  const livres = ultimo && Array.isArray(ultimo.outrosItens) ? (ultimo.outrosItens as OutroItem[]).filter((o) => !o.cancelado) : [];
  return (
    <Card className={cn(recente && "border-warning/50 bg-warning/5")}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <History className={cn("size-4", recente && "text-warning")} aria-hidden /> {t("solicitacoes.ultimo.titulo")}
          {ultimo && <span className={cn("font-semibold", ehRecente(ultimo.createdAt) && "text-warning")}>{ha(ultimo.createdAt)}</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!ultimo ? (
          <p className="text-muted-foreground">{t("solicitacoes.ultimo.primeiro")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link href={`/solicitacoes/${ultimo.id}`} className="font-mono font-semibold underline underline-offset-2">
                {formatNumber(ultimo.number)}
              </Link>
              <StatusBadge status={ultimo.status} />
              <PriorityBadge priority={ultimo.priority} />
              <span className="text-muted-foreground">{t("solicitacoes.ultimo.quando", { data: fmtDateTime(ultimo.createdAt, t.locale), nome: ultimo.createdBy.name })}</span>
            </div>
            <details>
              <summary className="cursor-pointer font-medium">{t("solicitacoes.ultimo.verItens", { n: ultimo.itens.length + livres.length + ultimo.ativos.length })}</summary>
              <ul className="mt-2 divide-y rounded-lg border bg-card px-3">
                {ultimo.itens.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3 py-1.5">
                    <span>
                      <span className="font-medium">{i.produto.code}</span> {i.produto.name}
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      {i.requested} {i.produto.unit}
                      {i.approved != null && i.approved !== i.requested && <span className="block text-xs text-muted-foreground">{t("solicitacoes.ultimo.aprovado", { n: i.approved })}</span>}
                    </span>
                  </li>
                ))}
                {livres.map((o, k) => (
                  <li key={`o${k}`} className="flex justify-between gap-3 py-1.5">
                    <span>{o.nome}</span>
                    <span className="tabular-nums">{o.quantity}</span>
                  </li>
                ))}
                {ultimo.ativos.map((a, k) => (
                  <li key={`a${k}`} className="py-1.5">
                    {a.tipo.nome}
                  </li>
                ))}
              </ul>
            </details>
            {outros.length > 0 && (
              <p className="text-muted-foreground">
                {t("solicitacoes.ultimo.antes")}{" "}
                {outros.map((o, k) => (
                  <span key={o.id}>
                    {k > 0 && ", "}
                    <Link href={`/solicitacoes/${o.id}`} className="underline underline-offset-2">
                      {formatNumber(o.number)}
                    </Link>{" "}
                    ({ha(o.createdAt)})
                  </span>
                ))}
              </p>
            )}
          </>
        )}
        {outrasBases.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="font-medium">{t("solicitacoes.ultimo.outrasBases", { nome: pessoa })}</p>
            <ul className="space-y-1.5">
              {outrasBases.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Link href={`/solicitacoes/${o.id}`} className="font-mono font-semibold underline underline-offset-2">
                    {formatNumber(o.number)}
                  </Link>
                  <span className="font-medium">{o.base.code}</span>
                  <StatusBadge status={o.status} />
                  <span className={ehRecente(o.createdAt) ? "font-medium text-warning" : "text-muted-foreground"}>{ha(o.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

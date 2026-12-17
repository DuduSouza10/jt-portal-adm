"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox, SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { useKeepForm } from "@/components/use-keep-form";
import { useServerMessage, useT } from "@/i18n/client";
import type { FormState } from "@/lib/action-result";
import { estouro, reais, somar } from "@/modules/financeiro/rules";
import { criarFinAction } from "../actions";

type Produto = { id: string; code: string; name: string; unit: string; preco: number };
type Linha = { key: number; produtoId: string; qtd: string };

export function NovoPedidoForm({ franquias, produtos, uso, limite }: { franquias: { id: string; code: string; name: string }[]; produtos: Produto[]; uso: Record<string, number>; limite: number }) {
  const t = useT();
  const tm = useServerMessage();
  const { state, pending, formProps } = useKeepForm<FormState>(criarFinAction, {});
  const proxima = useRef(1);
  const [baseId, setBaseId] = useState(franquias.length === 1 ? franquias[0].id : "");
  const [aceite, setAceite] = useState(false);
  const [linhas, setLinhas] = useState<Linha[]>([{ key: 0, produtoId: "", qtd: "" }]);
  const porId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);
  const opcoes = useMemo(() => produtos.map((p) => ({ value: p.id, label: p.name, hint: p.code, description: `${reais(p.preco)} / ${p.unit}` })), [produtos]);

  const mudar = (key: number, patch: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const itens = linhas.flatMap((l) => {
    const p = porId.get(l.produtoId);
    const quantidade = Number(l.qtd);
    return p && Number.isInteger(quantidade) && quantidade > 0 ? [{ produtoId: p.id, quantidade, preco: p.preco }] : [];
  });
  const incompleta = linhas.some((l) => (l.produtoId || l.qtd) && !(l.produtoId && Number.isInteger(Number(l.qtd)) && Number(l.qtd) > 0));
  const total = somar(itens);
  const usado = uso[baseId] ?? 0;
  const cabe = baseId ? estouro(limite, usado, total) : null;

  return (
    <form {...formProps} className="space-y-5">
      <input type="hidden" name="itens" value={JSON.stringify(itens)} />
      <Field label={t("financeiro.novo.franquia")} htmlFor="baseId">
        <SelectBox id="baseId" name="baseId" required value={baseId} onValueChange={setBaseId}>
          <option value="" disabled>
            {t("comum.escolha")}
          </option>
          {franquias.map((f) => (
            <option key={f.id} value={f.id}>
              {f.code} · {f.name}
            </option>
          ))}
        </SelectBox>
      </Field>

      <div className="space-y-3">
        <p className="text-sm font-medium">{t("financeiro.novo.insumos")}</p>
        {linhas.map((l, n) => {
          const p = porId.get(l.produtoId);
          const q = Number(l.qtd);
          return (
            <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto] sm:items-center">
              <Combobox
                value={l.produtoId}
                onValueChange={(v) => mudar(l.key, { produtoId: v })}
                options={opcoes.filter((o) => o.value === l.produtoId || !linhas.some((x) => x.produtoId === o.value))}
                placeholder={t("financeiro.novo.buscar")}
                aria-label={t("financeiro.novo.insumoN", { n: n + 1 })}
              />
              <Button type="button" variant="ghost" size="icon" className="sm:order-last" disabled={linhas.length === 1} aria-label={t("financeiro.novo.remover", { n: n + 1 })} onClick={() => setLinhas((ls) => ls.filter((x) => x.key !== l.key))}>
                <Trash2 />
              </Button>
              <Input type="number" min={1} max={100000} step={1} inputMode="numeric" value={l.qtd} placeholder={t("financeiro.novo.qtd")} aria-label={t("financeiro.novo.qtdN", { n: n + 1 })} onChange={(e) => mudar(l.key, { qtd: e.target.value })} />
              <p className="text-right text-sm tabular-nums">
                {p && <span className="block text-xs text-muted-foreground">{`${reais(p.preco)} / ${p.unit}`}</span>}
                <span className="font-semibold">{p && q > 0 ? reais(somar([{ preco: p.preco, quantidade: q }])) : "—"}</span>
              </p>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" onClick={() => setLinhas((ls) => [...ls, { key: proxima.current++, produtoId: "", qtd: "" }])}>
          <Plus /> {t("financeiro.novo.adicionar")}
        </Button>
      </div>

      <div className="space-y-1 rounded-lg border bg-muted/40 p-4">
        <p className="flex items-baseline justify-between gap-3">
          <span className="font-medium">{t("financeiro.novo.total")}</span>
          <span className="text-2xl font-semibold tabular-nums">{reais(total)}</span>
        </p>
        {limite > 0 && baseId && (
          <p className={cabe !== null ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>
            {cabe !== null ? t("financeiro.novo.passou", { cabe: reais(cabe) }) : t("financeiro.novo.limite", { usado: reais(usado), limite: reais(limite) })}
          </p>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="aceite" checked={aceite} onChange={(e) => setAceite(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>{t("financeiro.novo.aceite", { total: reais(total) })}</span>
      </label>

      {state.error && (
        <Alert variant="destructive">
          <AlertDescription>{tm(state.error)}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" disabled={pending || !baseId || !itens.length || incompleta || !aceite || cabe !== null}>
        {t(pending ? "comum.salvando" : "financeiro.novo.enviar")}
      </Button>
    </form>
  );
}

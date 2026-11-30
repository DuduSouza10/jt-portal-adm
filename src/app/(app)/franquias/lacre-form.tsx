"use client";

import { useMemo, useState } from "react";
import { Tag } from "lucide-react";
import { useKeepForm } from "@/components/use-keep-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, selectClass } from "@/components/form-field";
import { useServerMessage, useT } from "@/i18n/client";
import type { FormState } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import { criarAction } from "../solicitacoes/actions";

type Produto = { id: string; code: string; name: string; unit: string };
type Base = { id: string; code: string; name: string; regionalId: string; cicloAte: string | null; emAndamento: string | null };

/** "Lacre Door-to-Door (DZ)" / "Lacre First Mile (FB)": o nome que a franquia conhece (S24). */
export function nomeLacre(name: string) {
  const n = name.toLowerCase();
  if (n.includes("door")) return "Lacre Door-to-Door (DZ)";
  if (n.includes("first mile")) return "Lacre First Mile (FB)";
  return name;
}

/**
 * Pedido da franquia (S24): só lacres. Em vez de buscar produto, a franquia escolhe o lacre (DZ ou FB)
 * e a quantidade. Um lacre por pedido; o servidor confere de novo (franquia só pede lacre).
 */
export function LacreForm({ bases, produtos, disponivel }: { bases: Base[]; produtos: Produto[]; disponivel: Record<string, string[]> }) {
  const t = useT();
  const tm = useServerMessage();
  const { state, pending, formProps } = useKeepForm<FormState>(criarAction, {});
  const [baseId, setBaseId] = useState(bases.length === 1 ? bases[0].id : "");
  const base = bases.find((b) => b.id === baseId);
  const opcoes = useMemo(() => produtos.filter((p) => !base || (disponivel[base.regionalId] ?? []).includes(p.id)), [produtos, base, disponivel]);
  const [produtoId, setProdutoId] = useState("");
  const [qtd, setQtd] = useState("");
  const escolhido = opcoes.find((p) => p.id === produtoId);
  const travada = !!base?.cicloAte || !!base?.emAndamento;
  const invalid = !base || !escolhido || !(Number(qtd) > 0) || travada;

  return (
    <form {...formProps} className="space-y-4">
      <input type="hidden" name="itens" value={JSON.stringify(escolhido ? [{ produtoId: escolhido.id, quantity: Number(qtd) }] : [])} />
      <input type="hidden" name="outros" value="[]" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("solicitacoes.nova.base")} htmlFor="baseId">
          {bases.length === 1 ? (
            <>
              <input type="hidden" name="baseId" value={bases[0].id} />
              <p id="baseId" className="pt-2 text-sm font-medium">
                {bases[0].code} · {bases[0].name}
              </p>
            </>
          ) : (
            <select id="baseId" name="baseId" required className={selectClass} value={baseId} onChange={(e) => (setBaseId(e.target.value), setProdutoId(""))}>
              <option value="" disabled>
                {t("solicitacoes.nova.escolhaBase")}
              </option>
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("solicitacoes.nova.prioridade")} htmlFor="priority">
          <select id="priority" name="priority" className={selectClass} defaultValue="NORMAL">
            <option value="NORMAL">{t("solicitacoes.prioridade.NORMAL")}</option>
            <option value="URGENTE">{t("solicitacoes.prioridade.URGENTE")}</option>
          </select>
        </Field>
      </div>

      {base?.cicloAte && (
        <Alert>
          <AlertDescription className="text-foreground">{t("solicitacoes.nova.noCicloFranquia", { data: base.cicloAte })}</AlertDescription>
        </Alert>
      )}
      {base?.emAndamento && !base.cicloAte && (
        <Alert>
          <AlertDescription className="text-foreground">{t("solicitacoes.nova.emAndamento", { n: base.emAndamento })}</AlertDescription>
        </Alert>
      )}

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">{t("solicitacoes.lacres.qualLacre")}</legend>
        {base && opcoes.length === 0 && <p className="text-sm text-muted-foreground">{t("solicitacoes.lacres.semLacres")}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {opcoes.map((p) => (
            <label
              key={p.id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-xl border bg-card p-4 transition hover:border-primary/60",
                produtoId === p.id && "border-primary bg-primary/5 ring-1 ring-primary",
              )}
            >
              <input type="radio" name="lacre" className="size-4" checked={produtoId === p.id} onChange={() => setProdutoId(p.id)} />
              <Tag className="size-5 text-primary" aria-hidden />
              <span>
                <span className="block font-semibold">{nomeLacre(p.name)}</span>
                <span className="text-xs text-muted-foreground">
                  {p.code} · {p.unit}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field label={t("solicitacoes.nova.qtd")} htmlFor="qtd">
        <Input id="qtd" type="number" min={1} step={1} inputMode="numeric" value={qtd} onChange={(e) => setQtd(e.target.value)} className="max-w-40" />
      </Field>
      <Field label={t("solicitacoes.detalhe.observacao")} htmlFor="notes">
        <Input id="notes" name="notes" maxLength={500} />
      </Field>
      {state.error && <p className="text-sm text-destructive">{tm(state.error)}</p>}
      <Button type="submit" disabled={invalid || pending}>
        {pending ? t("comum.salvando") : t("solicitacoes.lacres.enviar")}
      </Button>
    </form>
  );
}

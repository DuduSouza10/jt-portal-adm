"use client";

import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/form-field";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { ASSUNTOS, NOTAS } from "@/modules/reclamacoes/rules";
import { criarReclamacaoAction } from "./actions";

/** E35: o questionário. A base só aparece para quem tem mais de uma. */
export function ReclamacaoForm({ bases }: { bases: { id: string; code: string; name: string }[] }) {
  const t = useT();
  return (
    <ActionForm action={criarReclamacaoAction} submitLabel={t("reclamacoes.enviar")}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("reclamacoes.nota")}</legend>
        <div className="grid max-w-md grid-cols-5 gap-2">
          {NOTAS.map((n) => (
            <label key={n} className="flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border px-1 py-2 text-center hover:bg-muted has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
              <input type="radio" name="nota" value={n} required className="sr-only" />
              <span className="text-lg font-semibold">{n}</span>
              <span className="text-[11px] text-muted-foreground">{t(`reclamacoes.nota_${n}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("reclamacoes.assunto")}>
          <SelectBox name="assunto" required aria-label={t("reclamacoes.assunto")}>
            <option value="">{t("reclamacoes.escolha")}</option>
            {ASSUNTOS.map((a) => (
              <option key={a} value={a}>
                {t(`reclamacoes.a_${a}`)}
              </option>
            ))}
          </SelectBox>
        </Field>
        {bases.length > 1 && (
          <Field label={t("reclamacoes.base")}>
            <SelectBox name="baseId" required aria-label={t("reclamacoes.base")}>
              <option value="">{t("reclamacoes.escolha")}</option>
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}
        <Field label={t("reclamacoes.pedido")} htmlFor="pedido">
          <Input id="pedido" name="pedido" maxLength={20} placeholder="SOL-000123" />
        </Field>
      </div>
      <Field label={t("reclamacoes.texto")} htmlFor="texto">
        <Textarea id="texto" name="texto" rows={4} minLength={10} maxLength={2000} required placeholder={t("reclamacoes.textoPh")} />
      </Field>
      <Field label={t("reclamacoes.sugestao")} htmlFor="sugestao">
        <Textarea id="sugestao" name="sugestao" rows={3} maxLength={1000} placeholder={t("reclamacoes.sugestaoPh")} />
      </Field>
    </ActionForm>
  );
}

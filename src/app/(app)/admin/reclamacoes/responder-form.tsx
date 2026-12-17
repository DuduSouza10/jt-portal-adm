"use client";

import { ActionForm } from "@/components/action-form";
import { SelectBox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { RECLAMACAO_STATUS } from "@/modules/reclamacoes/rules";
import { responderReclamacaoAction } from "@/app/(app)/reclamacoes/actions";

export function ResponderForm({ id, status, resposta }: { id: string; status: string; resposta: string | null }) {
  const t = useT();
  return (
    <ActionForm action={responderReclamacaoAction} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="max-w-xs">
        <SelectBox name="status" defaultValue={status} aria-label={t("reclamacoes.situacao")}>
          {RECLAMACAO_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`reclamacoes.st_${s}`)}
            </option>
          ))}
        </SelectBox>
      </div>
      <Textarea name="resposta" rows={3} maxLength={1000} defaultValue={resposta ?? ""} placeholder={t("reclamacoes.respostaPh")} aria-label={t("reclamacoes.resposta")} />
    </ActionForm>
  );
}

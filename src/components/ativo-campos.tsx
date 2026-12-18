"use client";

import { Field } from "@/components/form-field";
import { SelectBox } from "@/components/ui/combobox";
import { CampoComCamera } from "@/components/campo-com-camera";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { ATIVO_ESTADOS, COM_CAMERA, type AtivoEstado } from "@/modules/ativos/rules";

const TEXTOS = ["marca", "modelo", "serie", "imei", "local", "notaFiscal", "observacao"] as const;
export type DadosAtivo = { estado: AtivoEstado } & Partial<Record<(typeof TEXTOS)[number], string | null>>;

/** A9: estado e dados opcionais do ativo, iguais no cadastro dentro do pedido e na edição da ficha. */
export function AtivoCampos({ dados, prefixo }: { dados: DadosAtivo; prefixo: string }) {
  const t = useT();
  return (
    <>
      <Field label={t("ativos.campo.estado")} htmlFor={`${prefixo}estado`}>
        <SelectBox id={`${prefixo}estado`} name="estado" defaultValue={dados.estado}>
          {ATIVO_ESTADOS.map((e) => (
            <option key={e} value={e}>
              {t(`ativos.estado.${e}`)}
            </option>
          ))}
        </SelectBox>
      </Field>
      {TEXTOS.map((c) => (
        <Field key={c} label={t(`ativos.campo.${c}`)} htmlFor={prefixo + c}>
          {COM_CAMERA.has(c) ? (
            <CampoComCamera id={prefixo + c} name={c} defaultValue={dados[c]} />
          ) : (
            <Input id={prefixo + c} name={c} maxLength={300} autoComplete="off" defaultValue={dados[c] ?? ""} />
          )}
        </Field>
      ))}
    </>
  );
}

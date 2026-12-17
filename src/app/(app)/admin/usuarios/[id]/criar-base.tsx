"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { criarBaseRapidaAction } from "@/app/(app)/admin/estrutura/actions";
import { Field } from "@/components/form-field";
import { falhaDeEnvio } from "@/components/use-keep-form";
import { Button } from "@/components/ui/button";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { useServerMessage, useT } from "@/i18n/client";

export type BaseCriada = { id: string; code: string; name: string; type: "BASE" | "FRANQUIA" | "ALMOXARIFADO"; regionalId: string };

/**
 * E36: cria a franquia (ou base) que ainda não existe sem sair do cadastro do usuário.
 * Fica dentro do formulário do usuário: os campos não têm `name` (não vão no envio) e Enter cria a base em vez de salvar o usuário.
 */
export function CriarBase({ tipoInicial, soFranquia, regionais, busca, onCriada }: { tipoInicial: "BASE" | "FRANQUIA"; soFranquia: boolean; regionais: { id: string; code: string; name: string }[]; busca: string; onCriada: (b: BaseCriada) => void }) {
  const t = useT();
  const tm = useServerMessage();
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState(tipoInicial);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [regionalId, setRegionalId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, comecar] = useTransition();
  const titulo = t(tipo === "FRANQUIA" ? "usuarios.criarFranquia" : "usuarios.criarBase");

  function abrir() {
    setTipo(tipoInicial);
    setCode(busca.trim().toUpperCase());
    setName("");
    setRegionalId(regionais.length === 1 ? regionais[0].id : "");
    setErro(null);
    setAberto(true);
  }

  function criar() {
    if (enviando) return;
    setErro(null);
    comecar(async () => {
      try {
        const r = await criarBaseRapidaAction({ code, name, regionalId, type: tipo });
        if (!r.base) return setErro(r.error ?? "Erro inesperado. Tente novamente.");
        onCriada(r.base);
        setAberto(false);
      } catch (e) {
        setErro(falhaDeEnvio(e).error ?? null);
      }
    });
  }

  if (!aberto)
    return (
      <Button type="button" size="sm" variant="outline" onClick={abrir}>
        <Plus /> {t(tipoInicial === "FRANQUIA" ? "usuarios.criarFranquia" : "usuarios.criarBase")}
      </Button>
    );

  const enter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    criar();
  };
  return (
    <div className="space-y-3 rounded-lg border bg-background p-3" role="group" aria-label={titulo}>
      {soFranquia ? (
        <p className="text-sm font-medium">{titulo}</p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {(["FRANQUIA", "BASE"] as const).map((x) => (
            <Button key={x} type="button" size="sm" variant={tipo === x ? "default" : "outline"} aria-pressed={tipo === x} onClick={() => setTipo(x)}>
              {t(x === "FRANQUIA" ? "usuarios.criarFranquia" : "usuarios.criarBase")}
            </Button>
          ))}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("usuarios.novaSigla")} htmlFor="nova-sigla">
          <Input id="nova-sigla" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={enter} autoFocus />
        </Field>
        <Field label={t("usuarios.novaNome")} htmlFor="nova-nome">
          <Input id="nova-nome" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={enter} />
        </Field>
        <Field label={t("usuarios.novaRegional")}>
          <SelectBox value={regionalId} onValueChange={setRegionalId} aria-label={t("usuarios.novaRegional")}>
            <option value="" disabled>
              {t("comum.escolha")}
            </option>
            {regionais.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} · {r.name}
              </option>
            ))}
          </SelectBox>
        </Field>
      </div>
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {tm(erro)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={criar} disabled={enviando}>
          {enviando ? t("comum.salvando") : t("usuarios.criarMarcar")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setAberto(false)} disabled={enviando}>
          {t("usuarios.criarCancelar")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("usuarios.criarDica")}</span>
      </div>
    </div>
  );
}

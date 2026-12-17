"use client";

import { useState } from "react";
import { ImagePlus, Loader2, Send, X } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useServerMessage, useT } from "@/i18n/client";
import { DESTINOS, type Destino } from "@/modules/comunicados/rules";
import { enviarComunicadoAction } from "./actions";

type Regional = { id: string; code: string; name: string; grupos: number; pessoas: number };

/** Formulário do comunicado (E33). A imagem sobe antes pela rota de anexos (a server action limita a 1 MB). */
export function ComunicadoForm({ regionais }: { regionais: Regional[] }) {
  const t = useT();
  const tm = useServerMessage();
  const [regionalId, setRegionalId] = useState("");
  const [alvo, setAlvo] = useState<"grupos" | "pessoas" | "ambos">("ambos");
  const [destino, setDestino] = useState<Destino>("inicio");
  const [imagem, setImagem] = useState<{ id: string; url: string } | null>(null);
  const [subindo, setSubindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const escolhidas = regionalId ? regionais.filter((r) => r.id === regionalId) : regionais;
  const grupos = alvo === "pessoas" ? 0 : escolhidas.reduce((s, r) => s + r.grupos, 0);
  const pessoas = alvo === "grupos" ? 0 : escolhidas.reduce((s, r) => s + r.pessoas, 0);

  async function subir(f: File) {
    setSubindo(true);
    setErro(null);
    try {
      const fd = new FormData();
      fd.append("arquivo", f);
      const r = await fetch("/api/anexos", { method: "POST", body: fd });
      const j = (await r.json()) as { id?: string; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? "Erro inesperado. Tente novamente.");
      setImagem({ id: j.id, url: URL.createObjectURL(f) });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro inesperado. Tente novamente.");
    } finally {
      setSubindo(false);
    }
  }

  return (
    <ActionForm action={enviarComunicadoAction} submitLabel={t("comunicados.enviar")}>
      <input type="hidden" name="anexoId" value={imagem?.id ?? ""} />
      <input type="hidden" name="alvo" value={alvo} />
      <input type="hidden" name="destino" value={destino} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("comunicados.regional")}>
          <SelectBox name="regionalId" value={regionalId} onValueChange={setRegionalId}>
            <option value="">{t("comunicados.todas")}</option>
            {regionais.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} · {r.name}
              </option>
            ))}
          </SelectBox>
        </Field>
        <Field label={t("comunicados.alvo")}>
          <div className="flex flex-wrap gap-1">
            {(["ambos", "grupos", "pessoas"] as const).map((a) => (
              <Button key={a} type="button" size="sm" variant={alvo === a ? "default" : "outline"} onClick={() => setAlvo(a)}>
                {t(`comunicados.alvo_${a}`)}
              </Button>
            ))}
          </div>
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">{t("comunicados.vaiPara", { g: grupos, p: pessoas })}</p>
      <Field label={t("comunicados.tituloMsg")} htmlFor="titulo">
        <Input id="titulo" name="titulo" maxLength={80} required placeholder={t("comunicados.tituloPlaceholder")} />
      </Field>
      <Field label={t("comunicados.texto")} htmlFor="texto" hint={t("comunicados.textoDica")}>
        <Textarea id="texto" name="texto" rows={6} maxLength={2000} required placeholder={t("comunicados.textoPlaceholder")} />
      </Field>
      <Field label={t("comunicados.destino")} hint={destino === "reclamacoes" ? t("comunicados.destinoDica") : undefined}>
        <div className="flex flex-wrap gap-1">
          {DESTINOS.map((d) => (
            <Button key={d} type="button" size="sm" variant={destino === d ? "default" : "outline"} aria-pressed={destino === d} onClick={() => setDestino(d)}>
              {t(`comunicados.destino_${d}`)}
            </Button>
          ))}
        </div>
      </Field>
      <Field label={t("comunicados.imagem")} hint={t("comunicados.imagemDica")}>
        {imagem ? (
          <div className="flex items-start gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imagem.url} alt="" className="max-h-48 rounded-lg border" />
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setImagem(null)} aria-label={t("comunicados.removerImagem")}>
              <X />
            </Button>
          </div>
        ) : (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            {subindo ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            {t("comunicados.escolherImagem")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={subindo}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void subir(f);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {erro && <p className="text-xs text-destructive">{tm(erro)}</p>}
      </Field>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3">
        <Button type="submit" name="teste" value="1" variant="outline" disabled={subindo}>
          <Send /> {t("comunicados.testar")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("comunicados.testarDica")}</span>
      </div>
    </ActionForm>
  );
}

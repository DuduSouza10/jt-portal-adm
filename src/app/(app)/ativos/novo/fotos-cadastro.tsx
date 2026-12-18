"use client";

import { useState } from "react";
import { Camera, Loader2, RotateCcw } from "lucide-react";
import { compressPhoto } from "@/lib/compress-photo";
import { useServerMessage, useT } from "@/i18n/client";
import { FOTOS_CADASTRO, type FotoCadastro } from "@/modules/ativos/rules";

/** Fotos da plaqueta e do ativo no cadastro (pedido do Diogo, 2026-12-18). No celular, abre direto a câmera traseira. */
export function FotosCadastro({ obrigatorias }: { obrigatorias: boolean }) {
  const t = useT();
  const tm = useServerMessage();
  const [fotos, setFotos] = useState<Partial<Record<FotoCadastro, { id: string; previa: string }>>>({});
  const [ocupada, setOcupada] = useState<FotoCadastro | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(tipo: FotoCadastro, file: File | undefined) {
    if (!file) return;
    setOcupada(tipo);
    setErro(null);
    try {
      const blob = await compressPhoto(file);
      const fd = new FormData();
      fd.set("arquivo", new File([blob], `${tipo.toLowerCase()}.jpg`, { type: blob.type || file.type }));
      fd.set("tipo", tipo);
      const r = (await (await fetch("/api/ativos/fotos", { method: "POST", body: fd })).json()) as { id?: string; error?: string };
      if (r.id) setFotos((f) => ({ ...f, [tipo]: { id: r.id!, previa: URL.createObjectURL(blob) } }));
      else setErro(r.error ?? "Erro inesperado. Tente novamente.");
    } catch {
      setErro("Sem resposta do sistema. Confira a internet e tente de novo.");
    } finally {
      setOcupada(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        {FOTOS_CADASTRO.map((tipo) => {
          const f = fotos[tipo];
          const rotulo = t(`ativos.novo.foto_${tipo}`);
          return (
            <label key={tipo} className="flex cursor-pointer flex-col gap-1.5 text-sm font-medium">
              {rotulo}
              {obrigatorias && !f && <span className="sr-only">{t("ativos.novo.fotoObrigatoria")}</span>}
              <span className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted/30 hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
                {f ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.previa} alt={rotulo} className="size-full object-cover" />
                    <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-md bg-background/90 px-2 py-1 text-xs">
                      <RotateCcw className="size-3.5" /> {t("ativos.novo.trocarFoto")}
                    </span>
                  </>
                ) : ocupada === tipo ? (
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                ) : (
                  <span className="flex flex-col items-center gap-1 text-muted-foreground">
                    <Camera className="size-7" />
                    <span className="text-xs font-normal">{t("ativos.novo.tirarFoto")}</span>
                  </span>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="sr-only"
                  disabled={!!ocupada}
                  onChange={(e) => {
                    void enviar(tipo, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </span>
            </label>
          );
        })}
      </div>
      <input type="hidden" name="fotoPlaqueta" value={fotos.PLAQUETA?.id ?? ""} />
      <input type="hidden" name="fotoAtivo" value={fotos.ATIVO?.id ?? ""} />
      {erro && <p className="text-sm text-destructive">{tm(erro)}</p>}
    </div>
  );
}

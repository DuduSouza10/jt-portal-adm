"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ClipboardPaste, Loader2, RotateCcw } from "lucide-react";
import { compressPhoto } from "@/lib/compress-photo";
import { Button } from "@/components/ui/button";
import { useServerMessage, useT } from "@/i18n/client";
import { FOTOS_CADASTRO, type FotoCadastro } from "@/modules/ativos/rules";

/**
 * Foto da plaqueta e do ativo (A10), no cadastro e na edição. Três jeitos: no celular o quadro abre a câmera ou a galeria;
 * no computador abre a pasta; e dá para colar (Ctrl+V em qualquer lugar da tela, ou o botão Colar).
 */
export function FotosAtivo({ obrigatorias }: { obrigatorias: boolean }) {
  const t = useT();
  const tm = useServerMessage();
  const [fotos, setFotos] = useState<Partial<Record<FotoCadastro, { id: string; previa: string }>>>({});
  const [ocupada, setOcupada] = useState<FotoCadastro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const atual = useRef({ fotos, ocupada });
  useEffect(() => {
    atual.current = { fotos, ocupada };
  }, [fotos, ocupada]);

  async function enviar(tipo: FotoCadastro, file: File | Blob | undefined) {
    if (!file) return;
    setOcupada(tipo);
    setErro(null);
    try {
      const blob = await compressPhoto(file instanceof File ? file : new File([file], "colada", { type: file.type }));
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

  // Ctrl+V com uma imagem copiada: vai para o primeiro quadro vazio (a plaqueta primeiro).
  useEffect(() => {
    const colar = (e: ClipboardEvent) => {
      const img = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!img || atual.current.ocupada) return;
      e.preventDefault();
      void enviar(FOTOS_CADASTRO.find((x) => !atual.current.fotos[x]) ?? "ATIVO", img);
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
  }, []);

  async function colarDoBotao(tipo: FotoCadastro) {
    try {
      for (const item of await navigator.clipboard.read()) {
        const tipoImg = item.types.find((x) => x.startsWith("image/"));
        if (tipoImg) return void (await enviar(tipo, await item.getType(tipoImg)));
      }
      setErro(t("ativos.fotos.semImagem"));
    } catch {
      setErro(t("ativos.fotos.useCtrlV"));
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        {FOTOS_CADASTRO.map((tipo) => {
          const f = fotos[tipo];
          const rotulo = t(`ativos.novo.foto_${tipo}`);
          return (
            <div key={tipo} className="flex flex-col gap-1.5 text-sm font-medium">
              <label className="flex cursor-pointer flex-col gap-1.5">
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
                    <span className="flex flex-col items-center gap-1 px-2 text-center text-muted-foreground">
                      <Camera className="size-7" />
                      <span className="text-xs font-normal">{t("ativos.fotos.escolher")}</span>
                    </span>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={!!ocupada}
                    onChange={(e) => {
                      void enviar(tipo, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {/* Alguns Android só abrem a galeria sem o "capture": este botão força a câmera. */}
                <label
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ${ocupada ? "pointer-events-none opacity-50" : ""}`}
                >
                  <Camera className="size-4" /> {t("ativos.fotos.camera")}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    disabled={!!ocupada}
                    onChange={(e) => {
                      void enviar(tipo, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                <Button type="button" size="sm" variant="outline" disabled={!!ocupada} onClick={() => void colarDoBotao(tipo)}>
                  <ClipboardPaste /> {t("ativos.fotos.colar")}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <input type="hidden" name="fotoPlaqueta" value={fotos.PLAQUETA?.id ?? ""} />
      <input type="hidden" name="fotoAtivo" value={fotos.ATIVO?.id ?? ""} />
      {erro && <p className="text-sm text-destructive">{tm(erro)}</p>}
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, LoaderCircle, X } from "lucide-react";
import { FotoEnvio } from "@/components/foto-envio";
import { Button } from "@/components/ui/button";
import { useServerMessage, useT } from "@/i18n/client";
import { compressPhoto } from "@/lib/compress-photo";
import type { FotoSeparacaoTipo } from "@/modules/solicitacoes/rules";

/** S35: uma das fotos do pedido separado (insumos ou caixa fechada). Fica salva assim que é tirada; dá para trocar ou remover até mandar para a expedição. */
export function FotoSeparacao({ solicitacaoId, tipo, numero, fotoId }: { solicitacaoId: string; tipo: FotoSeparacaoTipo; numero: string; fotoId: string | null }) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [id, setId] = useState(fotoId);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  async function enviar(url: string, init: RequestInit) {
    setOcupado(true);
    setErro("");
    try {
      const r = await fetch(url, init);
      const d = (await r.json().catch(() => null)) as { id?: string | null; error?: string } | null;
      if (r.ok && d) {
        setId(d.id ?? null);
        router.refresh();
      } else setErro(d?.error ? tm(d.error) : t("solicitacoes.expedicao.erroRede"));
    } catch {
      setErro(t("solicitacoes.expedicao.erroRede"));
    }
    setOcupado(false);
  }

  async function usar(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setErro(tm("A foto precisa ser JPG, PNG ou WEBP."));
    setOcupado(true);
    const corpo = new FormData();
    corpo.set("solicitacaoId", solicitacaoId);
    corpo.set("tipo", tipo);
    corpo.set("foto", await compressPhoto(file), "separacao.jpg");
    await enviar("/api/fotos-separacao", { method: "POST", body: corpo });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t(`solicitacoes.fotoSeparacao.tipo.${tipo}`)}</p>
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label={t(`solicitacoes.fotoSeparacao.tipo.${tipo}`)}
        onChange={(e) => {
          const f = e.target.files?.[0];
          void usar(f);
          e.target.value = "";
        }}
      />
      {id && (
        <div className="overflow-hidden rounded-md border">
          <FotoEnvio key={id} rota="/api/fotos-separacao" id={id} alt={`${t(`solicitacoes.fotoSeparacao.tipo.${tipo}`)} · ${numero}`} arquivo={`separacao-${numero}-${tipo.toLowerCase()}.jpg`} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className={id ? undefined : "h-14 w-full border-dashed"} disabled={ocupado} onClick={() => entrada.current?.click()}>
          {ocupado ? <LoaderCircle className="animate-spin" /> : <Camera />} {t(ocupado ? "solicitacoes.fotoSeparacao.salvando" : id ? "solicitacoes.expedicao.tirarOutra" : "solicitacoes.expedicao.tirarFoto")}
        </Button>
        {id && (
          <Button type="button" variant="ghost" disabled={ocupado} onClick={() => void enviar(`/api/fotos-separacao?solicitacao=${encodeURIComponent(solicitacaoId)}&tipo=${tipo}`, { method: "DELETE" })}>
            <X /> {t("solicitacoes.expedicao.removerFoto")}
          </Button>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}

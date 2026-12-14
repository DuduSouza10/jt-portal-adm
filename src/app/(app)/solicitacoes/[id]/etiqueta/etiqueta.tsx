"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogoImpressao } from "@/components/logo-impressao";
import { useT } from "@/i18n/client";
import { letraDoPapel } from "@/modules/solicitacoes/papel-envio";

type Campos = { numero: string; deNome: string; deLocal: string; paraNome: string; paraLocal: string; dataHora: string };

/** Data e hora de agora no horário de Brasília (dd/mm/aaaa hh:mm). */
const agora = () =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date()).replace(",", "");

/** Formulário (só na tela) + a folha, que é a única coisa que sai na impressão. */
export function EtiquetaEnvio({ inicial, qr }: { inicial: Omit<Campos, "dataHora">; /** QR do pedido (o mesmo da guia), em data URL. */ qr: string }) {
  const t = useT();
  const [c, setC] = useState<Campos>(() => ({ ...inicial, dataHora: agora() }));
  const campo = (k: keyof Campos) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{t(`solicitacoes.etiqueta.${k}`)}</Label>
      <Input id={k} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} />
    </div>
  );
  // "(base)" nunca se parte (nem no hífen de "CLM-SP"): se não couber, desce inteiro para a linha de baixo.
  const linha = (nome: string, local: string) => (
    <>
      {nome.trim()}
      {local.trim() && (
        <>
          {" "}
          <span className="whitespace-nowrap">({local.trim()})</span>
        </>
      )}
    </>
  );
  // Para o cálculo, o "(base)" conta como uma palavra só.
  const junto = (nome: string, local: string) => [nome.trim(), local.trim() && `(${local.trim().replace(/\s+/g, "_")})`].filter(Boolean).join(" ");
  const de = t("solicitacoes.etiqueta.de");
  // A maior letra que cabe na folha, pelo tamanho dos nomes (pedido do Diogo: grande, mas tudo numa folha só).
  const letra = letraDoPapel([`${de}: ${junto(c.deNome, c.deLocal)}`, t("solicitacoes.etiqueta.para"), junto(c.paraNome, c.paraLocal)]);

  return (
    <div className="space-y-4">
      {/* A4 deitado sem margem de página: assim o navegador não imprime título, endereço e data no papel. As margens
          do modelo (3 cm em cima/embaixo, 2,5 cm dos lados) ficam no próprio papel (24 mm + o espaço da página). */}
      <style>{`@page { size: A4 landscape; margin: 0; }`}</style>
      <div className="space-y-4 print:hidden">
        <p className="text-sm text-muted-foreground">{t("solicitacoes.etiqueta.ajuda")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {campo("numero")}
          {campo("deNome")}
          {campo("deLocal")}
          {campo("paraNome")}
          {campo("paraLocal")}
          {campo("dataHora")}
        </div>
        <Button size="lg" onClick={() => window.print()}>
          <Printer /> {t("solicitacoes.etiqueta.imprimir")}
        </Button>
      </div>
      {/* Papel sempre branco com tinta preta (impressão): não usa os tokens do tema.
          Na tela, a folha é uma miniatura proporcional do A4 (unidades cqw); na impressão, tamanhos reais. */}
      <div className="mx-auto max-w-[297mm] [container-type:inline-size] print:fixed print:inset-0 print:z-50 print:m-0 print:max-w-none print:[container-type:normal]">
        {/* Na impressão: exatamente uma folha A4 deitada (297 × 210 mm), com o conteúdo distribuído do topo ao pé. */}
        <article
          className="flex aspect-[297/210] flex-col items-center gap-[7.4cqw] overflow-hidden border bg-white px-[8.4cqw] py-[10.1cqw] text-center text-[5.7cqw] leading-tight font-bold text-black print:box-border print:h-[210mm] print:w-[297mm] print:aspect-auto print:justify-between print:gap-0 print:border-0 print:px-[25mm] print:py-[18mm] print:text-[length:var(--letra-impressao)] print:break-inside-avoid"
          style={{ fontFamily: "Aptos, 'Segoe UI', Arial, sans-serif", "--letra-impressao": `${letra}pt` } as React.CSSProperties}
        >
          {/* Logo no canto de cima, à esquerda, e o nº do pedido à direita, para a expedição achar os insumos (pedido do
              Diogo, 2026-12-14). A margem negativa devolve a folga entre os blocos (a folha não cresce). */}
          <div className="-mb-[5cqw] flex items-center justify-between self-stretch print:mb-0">
            <LogoImpressao className="h-[3.4cqw] print:h-[10mm]" />
            <div className="flex items-center gap-[1.4cqw] print:gap-[4mm]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={t("solicitacoes.etiqueta.qrAlt")} className="size-[6.7cqw] print:size-[20mm]" />
              {c.numero.trim() && <p className="font-mono text-[3.6cqw] leading-none print:text-[26pt]">{c.numero.trim()}</p>}
            </div>
          </div>
          <p>
            {de}: {linha(c.deNome, c.deLocal)}
          </p>
          <p>{t("solicitacoes.etiqueta.para")}</p>
          <p>{linha(c.paraNome, c.paraLocal)}</p>
          {/* Data e hora grande no canto de baixo, à direita, para aparecer nas fotos das mercadorias. */}
          {c.dataHora.trim() && <p className="-mt-[4.5cqw] self-end text-[3.6cqw] print:mt-0 print:text-[26pt]">{c.dataHora.trim()}</p>}
        </article>
      </div>
    </div>
  );
}

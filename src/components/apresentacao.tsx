"use client";

import { Children, useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { ChevronLeft, ChevronRight, FileDown, Presentation, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/** Tamanho fixo do slide (16:9). Ele é desenhado neste tamanho e só encolhe ou cresce para caber. */
const L = 1280;
const A = 720;

function Escalado({ escala, children }: { escala: number; children: React.ReactNode }) {
  return (
    <div style={{ width: L * escala, height: A * escala }} className="overflow-hidden">
      <div style={{ width: L, height: A, transform: `scale(${escala})`, transformOrigin: "0 0" }}>{children}</div>
    </div>
  );
}

/**
 * Slides na tela, um embaixo do outro, com "Apresentar" (tela cheia, setas do teclado ou clique) e "Salvar em PDF"
 * (impressão do navegador, uma página por slide). Cada filho é um slide de 1280 × 720.
 */
export function Apresentacao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const t = useT();
  const slides = Children.toArray(children);
  const area = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  const [atual, setAtual] = useState<number | null>(null);
  const [janela, setJanela] = useState({ w: L, h: A });
  const [imprimindo, setImprimindo] = useState(false);
  const aberta = atual !== null;

  useEffect(() => {
    if (!area.current) return;
    const ro = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    ro.observe(area.current);
    return () => ro.disconnect();
  }, []);

  const ir = useCallback((d: number) => setAtual((i) => (i === null ? i : Math.min(slides.length - 1, Math.max(0, i + d)))), [slides.length]);
  const fechar = useCallback(() => {
    setAtual(null);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  function apresentar() {
    setJanela({ w: window.innerWidth, h: window.innerHeight });
    setAtual(0);
    // Sem permissão de tela cheia, a apresentação ocupa a janela do navegador mesmo assim.
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  useEffect(() => {
    if (!aberta) return;
    const tecla = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) ir(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) ir(-1);
      else if (e.key === "Home") setAtual(0);
      else if (e.key === "End") setAtual(slides.length - 1);
      else if (e.key === "Escape") fechar();
      else return;
      e.preventDefault();
    };
    const medir = () => setJanela({ w: window.innerWidth, h: window.innerHeight });
    const saiu = () => !document.fullscreenElement && setAtual(null); // Esc na tela cheia chega como fullscreenchange
    window.addEventListener("keydown", tecla);
    window.addEventListener("resize", medir);
    document.addEventListener("fullscreenchange", saiu);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("resize", medir);
      document.removeEventListener("fullscreenchange", saiu);
      document.body.style.overflow = "";
    };
  }, [aberta, ir, fechar, slides.length]);

  function salvarPdf() {
    const antes = document.title;
    document.title = titulo; // vira o nome sugerido do arquivo
    flushSync(() => setImprimindo(true));
    const fim = () => {
      window.removeEventListener("afterprint", fim);
      document.title = antes;
      setImprimindo(false);
    };
    window.addEventListener("afterprint", fim);
    // Espera o logo carregar na cópia que vai para a impressão.
    const imgs = [...document.querySelectorAll<HTMLImageElement>("#slides-impressao img")];
    void Promise.all(imgs.map((i) => i.decode().catch(() => {}))).then(() => window.print());
  }

  const escalaJanela = Math.min(janela.w / L, janela.h / A);
  const botao = "grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/25 disabled:opacity-30";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={apresentar}>
          <Presentation /> {t("resumo.apresentar")}
        </Button>
        <Button variant="outline" onClick={salvarPdf} disabled={imprimindo}>
          <FileDown /> {t("resumo.pdf")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("resumo.dica")}</span>
      </div>
      <div ref={area} className="space-y-4">
        {largura > 0 &&
          slides.map((s, i) => (
            <div key={i} className="overflow-hidden rounded-xl border">
              <Escalado escala={largura / L}>{s}</Escalado>
            </div>
          ))}
      </div>

      {atual !== null &&
        createPortal(
          <div className="fixed inset-0 z-[100] grid place-items-center bg-black" onClick={() => ir(1)} role="dialog" aria-modal aria-label={titulo}>
            <Escalado escala={escalaJanela}>{slides[atual]}</Escalado>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 p-3 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
              <button type="button" className={botao} onClick={() => ir(-1)} disabled={atual === 0} aria-label={t("comum.anterior")}>
                <ChevronLeft />
              </button>
              <span className="min-w-16 text-center text-sm text-white tabular-nums">
                {atual + 1} / {slides.length}
              </span>
              <button type="button" className={botao} onClick={() => ir(1)} disabled={atual === slides.length - 1} aria-label={t("resumo.proximo")}>
                <ChevronRight />
              </button>
              <button type="button" className={botao} onClick={fechar} aria-label={t("chat.fechar")}>
                <X />
              </button>
            </div>
          </div>,
          document.body,
        )}

      {imprimindo &&
        createPortal(
          <div id="slides-impressao" className="hidden print:block">
            <style>{`@page { size: ${L}px ${A}px; margin: 0; } @media print { html, body { background: #111 !important; } body > *:not(#slides-impressao) { display: none !important; } #slides-impressao > div { break-after: page; break-inside: avoid; } #slides-impressao > div:last-child { break-after: auto; } #slides-impressao * { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }`}</style>
            {slides.map((s, i) => (
              <div key={i} style={{ width: L, height: A, overflow: "hidden" }}>
                {s}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

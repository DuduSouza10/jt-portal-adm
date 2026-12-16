"use client";

import { useRef, useState } from "react";
import { Camera, CircleCheck, ImageUp, TriangleAlert } from "lucide-react";
import { CameraScanButton } from "@/components/camera-scanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useServerMessage, useT } from "@/i18n/client";
import { compressPhoto } from "@/lib/compress-photo";
import { buscarPlaquetaAction, type PlaquetaAchada } from "../../ativos/actions";
import { CadastrarAtivoNoPedido, type OpcoesCadastro } from "./cadastrar-ativo";

export type LinhaAtivo = { id: string; tipoId: string; tipo: string };
type Peca = { plaqueta: string; achada: PlaquetaAchada | null; fotoId: string; previa: string; confirmaTipo: boolean };

const pronta = (l: LinhaAtivo, p: Peca) => !!p.achada?.ok && !!p.fotoId && (p.achada.tipoId === l.tipoId || p.confirmaTipo);
const vazia: Peca = { plaqueta: "", achada: null, fotoId: "", previa: "", confirmaTipo: false };

/**
 * A2: para cada ativo do pedido, quem separa lê (ou digita) a plaqueta e tira a foto dela. Sem os dois, o botão de
 * concluir fica travado; o servidor confere tudo de novo.
 */
export function AtivosSeparacao({ linhas, onPronto, cadastro }: { linhas: LinhaAtivo[]; onPronto: (ok: boolean) => void; cadastro?: OpcoesCadastro }) {
  const t = useT();
  const tm = useServerMessage();
  const [pecas, setPecas] = useState<Record<string, Peca>>(() => Object.fromEntries(linhas.map((l) => [l.id, vazia])));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState("");
  // Dois aparelhos seguidos costumam sair da mesma base: o segundo cadastro já vem com a do primeiro.
  const [baseOrigem, setBaseOrigem] = useState(cadastro?.baseId ?? "");
  // Dois seletores por item: um abre direto a câmera, o outro deixa escolher uma imagem já salva (galeria ou arquivos).
  const fotoRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const galeriaRefs = useRef<Record<string, HTMLInputElement | null>>({});
  // Guarda também fora do estado: duas respostas do servidor que chegam juntas não se atropelam.
  const atual = useRef(pecas);

  function mudar(id: string, patch: Partial<Peca>) {
    atual.current = { ...atual.current, [id]: { ...atual.current[id], ...patch } };
    setPecas(atual.current);
    const todas = linhas.map((l) => atual.current[l.id]);
    const repetida = new Set(todas.map((p) => (p.achada?.ok ? p.achada.plaqueta : p.plaqueta))).size !== todas.length;
    onPronto(!repetida && linhas.every((l) => pronta(l, atual.current[l.id])));
  }

  async function buscar(id: string, lido: string) {
    if (!lido.trim()) return;
    const r = await buscarPlaquetaAction(lido);
    // A pessoa pode ter digitado outra coisa enquanto o servidor respondia.
    if (atual.current[id].plaqueta !== lido) return;
    const outra = r.ok && linhas.some((l) => l.id !== id && atual.current[l.id].achada?.ok && atual.current[l.id].plaqueta === r.plaqueta);
    mudar(id, outra ? { achada: { ok: false, error: "Esta plaqueta já foi lida em outro item deste pedido." } } : { achada: r, ...(r.ok && { plaqueta: r.plaqueta }) });
  }

  async function enviarFoto(id: string, file: File | undefined) {
    if (!file) return;
    setOcupado(id);
    setErros((e) => ({ ...e, [id]: "" }));
    try {
      const blob = await compressPhoto(file);
      const fd = new FormData();
      fd.set("arquivo", new File([blob], "plaqueta.jpg", { type: blob.type || file.type }));
      const r = (await (await fetch("/api/ativos/fotos", { method: "POST", body: fd })).json()) as { id?: string; error?: string };
      if (r.id) mudar(id, { fotoId: r.id, previa: URL.createObjectURL(blob) });
      else setErros((e) => ({ ...e, [id]: r.error ?? "Erro inesperado. Tente novamente." }));
    } catch {
      setErros((e) => ({ ...e, [id]: "Erro inesperado. Tente novamente." }));
    } finally {
      setOcupado("");
    }
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name="ativos" value={JSON.stringify(linhas.map((l) => ({ linhaId: l.id, plaqueta: pecas[l.id].plaqueta, fotoId: pecas[l.id].fotoId, confirmaTipo: pecas[l.id].confirmaTipo })))} />
      {linhas.map((l) => {
        const p = pecas[l.id];
        const a = p.achada;
        const outroTipo = a?.ok && a.tipoId !== l.tipoId;
        return (
          <fieldset key={l.id} className="space-y-2 rounded-lg border p-3 text-sm">
            <legend className="px-1 font-medium">{l.tipo}</legend>
            <div className="flex gap-2">
              <Input
                value={p.plaqueta}
                placeholder={t("ativos.separar.plaquetaPh")}
                aria-label={t("ativos.separar.plaquetaDe", { tipo: l.tipo })}
                autoCapitalize="characters"
                autoComplete="off"
                className="h-11 font-mono uppercase"
                onChange={(e) => mudar(l.id, { plaqueta: e.target.value, achada: null, confirmaTipo: false })}
                onBlur={(e) => !a && buscar(l.id, e.target.value)}
                onKeyDown={(e) => {
                  // Leitor de código de barras termina com Enter: busca a plaqueta em vez de enviar o formulário.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  void buscar(l.id, e.currentTarget.value);
                }}
              />
              <CameraScanButton
                title={t("ativos.separar.escanear")}
                onResult={(txt) => {
                  mudar(l.id, { plaqueta: txt, achada: null, confirmaTipo: false });
                  void buscar(l.id, txt);
                }}
              />
            </div>
            {a && !a.ok && <p className="font-medium text-destructive">{tm(a.error)}</p>}
            {a && !a.ok && a.cadastrar && cadastro && (
              <CadastrarAtivoNoPedido
                key={a.cadastrar}
                plaqueta={a.cadastrar}
                tipoId={l.tipoId}
                opcoes={{ ...cadastro, baseId: baseOrigem }}
                onCadastrado={(base) => {
                  setBaseOrigem(base);
                  void buscar(l.id, atual.current[l.id].plaqueta);
                }}
              />
            )}
            {a?.ok && (
              <div className="rounded-md bg-muted p-2">
                <p className="font-medium">
                  {a.tipo} {[a.marca, a.modelo].filter(Boolean).join(" ")}
                </p>
                <p className="text-xs text-muted-foreground">{t("ativos.separar.estaEm", { base: a.base, pessoa: a.responsavel ?? "—" })}</p>
              </div>
            )}
            {outroTipo && (
              <label className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-2">
                <input type="checkbox" className="mt-0.5 size-4" checked={p.confirmaTipo} onChange={(e) => mudar(l.id, { confirmaTipo: e.target.checked })} />
                <span>
                  <TriangleAlert className="mr-1 inline size-4 text-warning" aria-hidden />
                  {t("ativos.separar.outroTipo", { pedido: l.tipo, lido: a.tipo })}
                </span>
              </label>
            )}
            {(["camera", "galeria"] as const).map((origem) => (
              <input
                key={origem}
                ref={(el) => {
                  (origem === "camera" ? fotoRefs : galeriaRefs).current[l.id] = el;
                }}
                type="file"
                accept="image/*"
                {...(origem === "camera" && { capture: "environment" as const })}
                className="sr-only"
                tabIndex={-1}
                aria-label={t("ativos.separar.fotoDe", { tipo: l.tipo })}
                onChange={(e) => {
                  void enviarFoto(l.id, e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            ))}
            <div className="flex flex-wrap items-center gap-3">
              {p.previa && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.previa} alt={t("ativos.separar.fotoDe", { tipo: l.tipo })} className="h-16 w-20 rounded-md border object-cover" />
              )}
              <Button type="button" variant="outline" className="h-11" disabled={ocupado === l.id} onClick={() => fotoRefs.current[l.id]?.click()}>
                <Camera /> {ocupado === l.id ? t("comum.salvando") : t(p.fotoId ? "ativos.separar.trocarFoto" : "ativos.separar.tirarFoto")}
              </Button>
              <Button type="button" variant="outline" className="h-11" disabled={ocupado === l.id} onClick={() => galeriaRefs.current[l.id]?.click()}>
                <ImageUp /> {t("ativos.separar.anexarFoto")}
              </Button>
              {pronta(l, p) && <CircleCheck className="size-5 text-success" aria-label={t("ativos.separar.pronto")} />}
            </div>
            {erros[l.id] && <p className="font-medium text-destructive">{tm(erros[l.id])}</p>}
          </fieldset>
        );
      })}
    </div>
  );
}

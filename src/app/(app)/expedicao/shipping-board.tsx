"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, ScanLine, Search, Truck, X } from "lucide-react";
import { useServerMessage, useT } from "@/i18n/client";
import type { Locale } from "@/i18n/config";
import type { Prioridade } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { compressPhoto } from "@/lib/compress-photo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CameraScanButton } from "@/components/camera-scanner";
import { PriorityBadge } from "../solicitacoes/badges";
import { cn } from "@/lib/utils";
import { lookupScanAction } from "./actions";

export type ReadyOrder = {
  id: string;
  number: string;
  priority: Prioridade;
  partial: boolean;
  separatedAt: string | null;
  baseCode: string;
  baseName: string;
  baseCity: string | null;
  regional: string;
  items: number;
  ativos: number;
};
export type ShippedOrder = {
  id: string;
  number: string;
  shippedAt: string;
  tripId: string | null;
  volumes: number | null;
  baseCode: string;
};

const time = (iso: string, locale: Locale) => new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dateTime = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function ShippingBoard({
  ready,
  shipped,
  preselect,
  regionalInicial = "",
  buscaInicial = "",
}: {
  ready: ReadyOrder[];
  shipped: ShippedOrder[];
  preselect?: string;
  /** Filtro da lista (fica no endereço: ?regional=SPN&q=ARA), para salvar o link de cada regional. */
  regionalInicial?: string;
  buscaInicial?: string;
}) {
  const t = useT();
  const tm = useServerMessage();
  const router = useRouter();
  const scanRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [scan, setScan] = useState("");
  const [scanError, setScanError] = useState("");
  const [selected, setSelected] = useState<string[]>(() => (preselect && ready.some((o) => o.id === preselect) ? [preselect] : []));
  const [tripId, setTripId] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [arrastando, setArrastando] = useState(false);
  const [volumes, setVolumes] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");

  const [regional, setRegional] = useState(regionalInicial);
  const [busca, setBusca] = useState(buscaInicial);
  const regionais = useMemo(() => [...new Set(ready.map((o) => o.regional))].sort(), [ready]);
  const byId = useMemo(() => new Map(ready.map((o) => [o.id, o])), [ready]);
  // Só a lista é filtrada: o bipe da guia continua achando qualquer pedido.
  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return ready.filter(
      (o) =>
        (!regional || o.regional === regional) &&
        (!termo || [o.baseCode, o.baseName, o.baseCity ?? "", o.number].some((v) => v.toLowerCase().includes(termo))),
    );
  }, [ready, regional, busca]);
  const groups = useMemo(() => {
    const m = new Map<string, ReadyOrder[]>();
    for (const o of visiveis) m.set(o.baseCode, [...(m.get(o.baseCode) ?? []), o]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [visiveis]);
  function filtrar(r: string, q: string) {
    setRegional(r);
    setBusca(q);
    const u = new URL(window.location.href);
    if (r) u.searchParams.set("regional", r);
    else u.searchParams.delete("regional");
    if (q.trim()) u.searchParams.set("q", q.trim());
    else u.searchParams.delete("q");
    window.history.replaceState(null, "", u);
  }
  const chosen = selected.map((id) => byId.get(id)).filter((o): o is ReadyOrder => !!o);

  const add = (ids: string[]) => setSelected((s) => [...new Set([...s, ...ids])]);
  // Abriu pelo QR do papel de envio (?pedido=) e o pedido não está pronto para carregar: diz o porquê
  // (ex.: ainda em separação). Se ficou pronto agora há pouco, entra na lista.
  useEffect(() => {
    if (!preselect || ready.some((o) => o.id === preselect)) return;
    let vivo = true;
    lookupScanAction(`/solicitacoes/${preselect}`).then((r) => {
      if (!vivo) return;
      if (r.ok) {
        setSelected((s) => [...new Set([...s, r.id])]);
        router.refresh();
      } else setScanError(tm(r.error));
    });
    return () => {
      vivo = false;
    };
    // Só na abertura da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect]);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const focusScan = () => {
    setTimeout(() => scanRef.current?.focus(), 0);
  };

  function onScan(e: React.FormEvent) {
    e.preventDefault();
    lookup(scan);
  }

  function lookup(raw: string) {
    setScan("");
    if (!raw.trim()) return;
    start(async () => {
      const r = await lookupScanAction(raw);
      if (!r.ok) {
        setScanError(tm(r.error));
        toast.error(tm(r.error));
        focusScan();
        return;
      }
      setScanError("");
      if (!byId.has(r.id)) router.refresh(); // separado agora há pouco: recarrega a lista
      add([r.id]);
      const o = byId.get(r.id);
      toast.success(o ? t("solicitacoes.expedicao.adicionado", { number: o.number, base: o.baseCode }) : t("solicitacoes.expedicao.adicionadoGenerico"));
      focusScan();
    });
  }

  /** Foto do envio: tirada, escolhida, arrastada ou colada (Ctrl+V). */
  async function usarFoto(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setFormError(tm("A foto precisa ser JPG, PNG ou WEBP."));
    const blob = await compressPhoto(file);
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhoto(blob);
    setPhotoUrl(URL.createObjectURL(blob));
    setFormError("");
  }

  // Ctrl+V vale na tela toda enquanto há pedido escolhido. Texto colado num campo (ex.: ID da viagem) segue normal,
  // mesmo quando a cópia também traz uma imagem (Excel faz isso).
  useEffect(() => {
    if (!chosen.length || pending) return;
    const colar = (e: ClipboardEvent) => {
      const img = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
      const emCampo = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (!img || (emCampo && e.clipboardData?.getData("text/plain"))) return;
      e.preventDefault();
      void usarFoto(img);
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
  });

  function removerFoto() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhoto(null);
    setPhotoUrl("");
    if (photoRef.current) photoRef.current.value = ""; // senão escolher o mesmo arquivo de novo não faz nada
  }

  function clearForm() {
    removerFoto();
    setSelected([]);
    setTripId("");
    setVolumes("");
    setNotes("");
  }

  function confirm() {
    if (!chosen.length) return;
    if (!tripId.trim()) return setFormError(t("solicitacoes.expedicao.erroViagem"));
    if (!photo) return setFormError(t("solicitacoes.expedicao.erroFoto"));
    setFormError("");
    const fd = new FormData();
    chosen.forEach((o) => fd.append("id", o.id));
    fd.set("tripId", tripId.trim());
    fd.set("shippingNotes", notes);
    if (chosen.length === 1 && volumes) fd.set("volumes", volumes);
    fd.set("photo", photo, "envio.jpg");
    start(async () => {
      const res = await fetch("/api/expedicao/enviar", { method: "POST", body: fd }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (!res?.ok || !data) {
        setFormError(data?.error ? tm(data.error) : t("solicitacoes.expedicao.erroRede"));
        return;
      }
      const { shipped: ok, failed } = data as { shipped: string[]; failed: { id: string; error: string }[] };
      if (ok.length) toast.success(ok.length === 1 ? t("solicitacoes.expedicao.enviado", { number: ok[0] }) : t("solicitacoes.expedicao.enviados", { n: ok.length }));
      failed.forEach((f) => toast.error(`${byId.get(f.id)?.number ?? t("solicitacoes.expedicao.pedido")}: ${tm(f.error)}`));
      clearForm();
      router.refresh();
      focusScan();
    });
  }

  return (
    <div className="space-y-4">
      <Card className="border-primary/30">
        <CardContent className="space-y-3">
          <form onSubmit={onScan} className="flex gap-2">
            <div className="relative flex-1">
              <ScanLine className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-primary" />
              <Input
                ref={scanRef}
                autoFocus={!preselect}
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                placeholder={t("solicitacoes.expedicao.scanPh")}
                aria-label={t("solicitacoes.expedicao.codigoGuia")}
                autoComplete="off"
                className="h-12 pl-10 text-base"
              />
            </div>
            <CameraScanButton title={t("solicitacoes.expedicao.escanearGuia")} onResult={lookup} />
            <Button type="submit" size="lg" className="h-12" disabled={pending}>
              {t("comum.buscar")}
            </Button>
          </form>
          {scanError && <p className="text-sm font-medium text-destructive">{scanError}</p>}

          {chosen.length > 0 && (
            <div
              className={cn("space-y-3 rounded-lg border bg-accent/40 p-3", arrastando && "border-primary ring-2 ring-primary/40")}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                setArrastando(false);
                if (!pending) void usarFoto(e.dataTransfer.files[0]);
              }}
            >
              <p className="text-sm font-medium">
                {chosen.length === 1 ? t("solicitacoes.expedicao.umParaEnviar") : t("solicitacoes.expedicao.nMesmaViagem", { n: chosen.length })}
              </p>
              <div className="flex flex-wrap gap-2">
                {chosen.map((o) => (
                  <Badge key={o.id} variant="secondary" className="h-7 gap-1 text-sm">
                    {o.number} → {o.baseCode}
                    <button type="button" onClick={() => toggle(o.id)} aria-label={t("solicitacoes.expedicao.tirar", { number: o.number })} className="ml-1 rounded hover:bg-foreground/10">
                      <X className="size-3.5" />
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
                <div className="space-y-1">
                  <Label htmlFor="trip">{t("solicitacoes.expedicao.idViagem")}</Label>
                  <div className="flex gap-2">
                    <Input
                      id="trip"
                      value={tripId}
                      onChange={(e) => setTripId(e.target.value)}
                      maxLength={60}
                      autoComplete="off"
                      placeholder={t("solicitacoes.expedicao.viagemPh")}
                      autoFocus={!!preselect}
                      className="h-11 font-mono text-base"
                    />
                    <CameraScanButton
                      title={t("solicitacoes.expedicao.escanearViagem")}
                      onResult={(text) => {
                        setTripId(text.trim().slice(0, 60));
                        setFormError("");
                      }}
                    />
                  </div>
                </div>
                {chosen.length === 1 && (
                  <div className="space-y-1">
                    <Label htmlFor="volumes">{t("solicitacoes.expedicao.volumes")}</Label>
                    <Input id="volumes" type="number" min={1} inputMode="numeric" value={volumes} onChange={(e) => setVolumes(e.target.value)} className="h-11" />
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="photo">{t("solicitacoes.expedicao.fotoEnvio")}</Label>
                <input ref={photoRef} id="photo" type="file" accept="image/*" capture="environment" onChange={(e) => void usarFoto(e.target.files?.[0])} className="sr-only" />
                {photoUrl ? (
                  <div className="flex flex-wrap items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photoUrl} alt={t("solicitacoes.expedicao.fotoAlt")} className="size-24 rounded-md border object-cover" />
                    <Button type="button" variant="outline" onClick={() => photoRef.current?.click()}>
                      <Camera /> {t("solicitacoes.expedicao.tirarOutra")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={removerFoto} disabled={pending}>
                      <X /> {t("solicitacoes.expedicao.removerFoto")}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="h-16 w-full border-dashed text-base"
                    onClick={() => photoRef.current?.click()}
                  >
                    <Camera className="size-5" /> {arrastando ? t("solicitacoes.expedicao.soltarFoto") : t("solicitacoes.expedicao.tirarFoto")}
                  </Button>
                )}
                <p className="hidden text-xs text-muted-foreground sm:block">{t("solicitacoes.expedicao.fotoDica")}</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="snotes">{t("solicitacoes.detalhe.observacaoOpc")}</Label>
                <Input id="snotes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
              </div>
              {formError && <p className="text-sm font-medium text-destructive">{formError}</p>}
              <Button size="lg" className="h-12 w-full text-base" disabled={pending} onClick={confirm}>
                <Truck /> {pending ? t("solicitacoes.nova.enviando") : t("solicitacoes.expedicao.confirmar", { n: chosen.length })}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("solicitacoes.expedicao.prontos", { n: visiveis.length })}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {ready.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {regionais.length > 1 &&
                ["", ...regionais].map((r) => (
                  <Button key={r || "todas"} type="button" size="sm" variant={regional === r ? "default" : "outline"} onClick={() => filtrar(r, busca)}>
                    {r || t("solicitacoes.expedicao.todasRegionais")}
                    <span className="ml-1 opacity-70">{r ? ready.filter((o) => o.regional === r).length : ready.length}</span>
                  </Button>
                ))}
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={busca}
                  onChange={(e) => filtrar(regional, e.target.value)}
                  placeholder={t("solicitacoes.expedicao.buscaPh")}
                  aria-label={t("solicitacoes.expedicao.buscaPh")}
                  className="pl-8"
                />
              </div>
            </div>
          )}
          {!ready.length && <p className="text-sm text-muted-foreground">{t("solicitacoes.expedicao.nenhum")}</p>}
          {ready.length > 0 && !visiveis.length && <p className="text-sm text-muted-foreground">{t("solicitacoes.expedicao.nenhumFiltro")}</p>}
          {groups.map(([code, orders]) => (
            <div key={code} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">
                  {code} — {orders[0].baseName}
                  {orders[0].baseCity && <span className="font-normal text-muted-foreground"> · {orders[0].baseCity}</span>}
                </h3>
                {orders.length > 1 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => add(orders.map((o) => o.id))}
                  >
                    {t("solicitacoes.expedicao.selecionarTodos", { n: orders.length })}
                  </Button>
                )}
              </div>
              <div className="divide-y rounded-lg border bg-card">
                {orders.map((o) => {
                  const on = selected.includes(o.id);
                  return (
                    <label
                      key={o.id}
                      className={cn("flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3 hover:bg-muted/50", on && "bg-accent/60")}
                    >
                      <input type="checkbox" checked={on} onChange={() => toggle(o.id)} className="size-4 accent-primary" />
                      <span className="font-mono text-sm font-semibold">{o.number}</span>
                      <PriorityBadge priority={o.priority} />
                      {o.partial && <Badge variant="outline">{t("solicitacoes.expedicao.parcial")}</Badge>}
                      <span className="text-sm text-muted-foreground">{[o.items > 0 && t("solicitacoes.expedicao.nInsumos", { n: o.items }), o.ativos > 0 && t("solicitacoes.expedicao.nAtivos", { n: o.ativos })].filter(Boolean).join(" · ")}</span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {o.separatedAt && `${t("solicitacoes.expedicao.separadoEm", { data: dateTime(o.separatedAt, t.locale) })} · `}
                        <Link href={`/solicitacoes/${o.id}`} className="underline" onClick={(e) => e.stopPropagation()}>
                          {t("solicitacoes.expedicao.verItens")}
                        </Link>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("solicitacoes.expedicao.enviadosHoje", { n: shipped.length })}</CardTitle>
        </CardHeader>
        <CardContent>
          {!shipped.length && <p className="text-sm text-muted-foreground">{t("solicitacoes.expedicao.nadaHoje")}</p>}
          <div className="divide-y">
            {shipped.map((o) => (
              <Link key={o.id} href={`/solicitacoes/${o.id}`} className="flex flex-wrap gap-x-3 py-2 text-sm hover:bg-muted/50">
                <span className="font-mono font-semibold">{o.number}</span>
                <span className="font-medium">{o.baseCode}</span>
                <span className="text-muted-foreground">
                  {[o.tripId && t("solicitacoes.expedicao.viagem", { id: o.tripId }), o.volumes && t("solicitacoes.expedicao.vol", { n: o.volumes })].filter(Boolean).join(" · ")}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">{time(o.shippedAt, t.locale)}</span>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Download, FileSpreadsheet, LoaderCircle, TriangleAlert, Upload, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectBox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { useServerMessage, useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { baseDaAba, conciliarPlaqueta, plaquetaPadrao, reconhecerBase, reconhecerEstado, reconhecerTipo, semNumero, type Motivo } from "@/modules/ativos/importacao-rules";
import { lerAbasAtivos, PlanilhaInvalida } from "@/modules/ativos/planilha";
import { normalizarPlaqueta, type AtivoEstado } from "@/modules/ativos/rules";
import { MAX_FOTOS_IMPORTACAO } from "@/modules/ativos/schemas";
import { conferirPlaquetasAction, importarAtivosAction } from "../actions";
import { criarLeitorDeFotos } from "./ler-fotos";
import { campo, marcarArquivo, mudarImportacao, naTelaDeImportar, useImportacao, type Arquivo } from "./importacao-store";

type Tipo = { id: string; nome: string };
type Base = { id: string; code: string; name: string };
export type NoSistema = Awaited<ReturnType<typeof conferirPlaquetasAction>>[number];
type Item = {
  key: string;
  linha: number;
  nome: string;
  lida: string;
  plaqueta: string;
  motivo: Motivo | null;
  sugestao: string | null;
  foto: "CONFIRMADA" | "LIDA" | null;
  tipoId: string;
  serie: string | null;
  local: string | null;
  estado: AtivoEstado | null;
  observacao: string | null;
  fotos: { blob: Blob; url: string }[];
  mudarBase: boolean;
};
export type Planilha = { key: string; /** Arquivo escolhido (a lista do topo é por arquivo). */ origem: string; arquivo: string; baseLida: string; responsavel: string; baseId: string; itens: Item[] };
type Situacao = { tipo: "pendencia"; motivo: Motivo; onde?: undefined } | { tipo: "novo" | "atualizar" | "outraBase" | "preso"; onde?: NoSistema };

const PEDACO = 20;
const ENVIOS_JUNTOS = 4;
const opcional = (s: string) => (semNumero(s) ? null : s.slice(0, 300));
const COR: Record<Situacao["tipo"], string> = {
  pendencia: "border-warning/50 bg-warning/10 text-warning",
  novo: "border-success/40 bg-success/10 text-success",
  atualizar: "border-border bg-muted text-muted-foreground",
  outraBase: "border-primary/40 bg-primary/10 text-primary",
  preso: "border-warning/50 bg-warning/10 text-warning",
};

/**
 * A6: lê as planilhas de inventário no navegador (dados, fotos e QR das etiquetas), mostra a prévia para conferir e
 * só então grava. O que não tem plaqueta certa vira pendência da base.
 */
export function Importador({ tipos, bases }: { tipos: Tipo[]; bases: Base[] }) {
  const t = useT();
  const tm = useServerMessage();
  const entrada = useRef<HTMLInputElement>(null);
  // O estado mora fora da tela (importacao-store): trocar de tela no meio não interrompe a leitura nem a gravação.
  const { arquivos, planilhas, noSistema, progresso, avisos, fim } = useImportacao();
  const [setPlanilhas, setNoSistema, setProgresso, setAvisos, setFim] = [campo("planilhas"), campo("noSistema"), campo("progresso"), campo("avisos"), campo("fim")];
  const [soPendencias, setSoPendencias] = useState(false);
  // Voltou para a importação: o balão das outras telas já não precisa avisar.
  useEffect(() => mudarImportacao({ aviso: null }), []);
  const ocupado = !!progresso;

  async function conferir(plaquetas: string[]) {
    const lista = plaquetas.filter(Boolean);
    if (!lista.length) return;
    const achados = await conferirPlaquetasAction(lista);
    setNoSistema((m) => ({ ...m, ...Object.fromEntries(achados.map((a) => [a.plaqueta, a])) }));
  }

  async function ler(arquivos: File[]) {
    setFim(null);
    const erros: string[] = [];
    const lidas: Planilha[] = [];
    // Lista do topo: o que já está na tela fica como "lida"; os novos entram na fila.
    mudarImportacao((e) => ({
      arquivos: [
        ...e.arquivos.filter((a) => a.estado === "lida" && e.planilhas.some((p) => p.origem === a.nome) && !arquivos.some((x) => x.name === a.nome)),
        ...arquivos.map((a): Arquivo => ({ nome: a.name, estado: "fila" })),
      ],
    }));
    const leitor = await criarLeitorDeFotos();
    for (const arquivo of arquivos) {
      try {
        marcarArquivo(arquivo.name, { estado: "lendo" });
        setProgresso(t("ativos.importar.abrindo", { arquivo: arquivo.name }));
        const abas = lerAbasAtivos(new Uint8Array(await arquivo.arrayBuffer()));
        const totalArquivo = abas.reduce((s, a) => s + a.linhas.length, 0);
        let feitos = 0;
        for (const p of abas) {
          // Arquivo com várias abas de inventário (uma por base): cada aba vira uma planilha na tela.
          const nome = abas.length > 1 ? `${arquivo.name} · ${p.aba}` : arquivo.name;
          const itens: Item[] = [];
          for (const l of p.linhas) {
            feitos += 1;
            setProgresso(t("ativos.importar.lendo", { arquivo: nome, n: feitos, total: totalArquivo }));
            marcarArquivo(arquivo.name, { n: feitos, total: totalArquivo });
            const fotos: Item["fotos"] = [];
            const qrs: string[] = [];
            for (const caminho of l.fotos.slice(0, MAX_FOTOS_IMPORTACAO)) {
              const bytes = p.foto(caminho);
              // Já confirmou com uma foto: as outras só são reduzidas.
              const f = bytes && (await leitor(bytes, conciliarPlaqueta(l.plaqueta, qrs).foto !== "CONFIRMADA"));
              if (!f) continue;
              fotos.push({ blob: f.blob, url: URL.createObjectURL(f.blob) });
              if (f.qr) qrs.push(f.qr);
            }
            itens.push({
              key: `${nome}#${l.linha}`,
              linha: l.linha,
              nome: l.nome.slice(0, 200),
              lida: l.plaqueta.slice(0, 300),
              ...conciliarPlaqueta(l.plaqueta, qrs),
              tipoId: reconhecerTipo(l.nome, tipos)?.id ?? "",
              serie: opcional(l.serie),
              local: opcional(l.local),
              estado: reconhecerEstado(l.estado),
              observacao: opcional(l.observacao),
              fotos,
              mudarBase: false,
            });
          }
          const baseLida = p.base || baseDaAba(p.aba);
          const base = reconhecerBase(baseLida, `${arquivo.name} ${p.aba} ${p.titulo}`, bases);
          const lida: Planilha = { key: nome, origem: arquivo.name, arquivo: nome.slice(0, 200), baseLida, responsavel: p.responsavel, baseId: base?.id ?? "", itens };
          lidas.push(lida);
          // Confere no sistema antes de mostrar, para a situação de cada item já vir certa.
          await conferir(itens.map((i) => i.plaqueta)).catch(() => erros.push(t("ativos.importar.erroEnvio")));
          // Já aparece na tela enquanto as próximas são lidas.
          setPlanilhas((ps) => [...ps.filter((x) => x.key !== lida.key), lida]);
        }
        marcarArquivo(arquivo.name, { estado: "lida", n: totalArquivo, total: totalArquivo, abas: abas.length });
      } catch (e) {
        marcarArquivo(arquivo.name, { estado: "erro" });
        erros.push(`${arquivo.name}: ${t(e instanceof PlanilhaInvalida && e.message === "modelo" ? "ativos.importar.erroModelo" : "ativos.importar.erroArquivo")}`);
      }
    }
    setAvisos(erros);
    setProgresso("");
    if (!naTelaDeImportar() && lidas.length) mudarImportacao({ aviso: "lidas" });
  }

  const mudar = (key: string, patch: Partial<Item>) => setPlanilhas((ps) => ps.map((p) => ({ ...p, itens: p.itens.map((i) => (i.key === key ? { ...i, ...patch } : i)) })));

  /** Número corrigido na mão ou aceito da foto: vale o que a pessoa disse, se tiver o formato da etiqueta. */
  function corrigir(i: Item, digitado: string) {
    const plaqueta = normalizarPlaqueta(digitado);
    const certa = plaquetaPadrao(plaqueta);
    mudar(i.key, { plaqueta, motivo: certa ? null : plaqueta ? "SUSPEITA" : "SEM_PLAQUETA", foto: null, ...(certa && { sugestao: null }) });
    if (certa) void conferir([plaqueta]).catch(() => setAvisos([t("ativos.importar.erroEnvio")]));
  }

  const primeira = new Map<string, string>(); // plaqueta → item que fica com ela
  for (const i of planilhas.flatMap((p) => p.itens)) if (i.plaqueta && !i.motivo && !primeira.has(i.plaqueta)) primeira.set(i.plaqueta, i.key);
  function situacao(p: Planilha, i: Item): Situacao {
    if (i.motivo) return { tipo: "pendencia", motivo: i.motivo };
    if (primeira.get(i.plaqueta) !== i.key) return { tipo: "pendencia", motivo: "REPETIDA" };
    if (!i.tipoId) return { tipo: "pendencia", motivo: "SEM_TIPO" };
    const onde = noSistema[i.plaqueta];
    if (!onde) return { tipo: "novo" };
    if (onde.baseId === p.baseId) return { tipo: "atualizar", onde };
    return { tipo: onde.status === "BAIXA" || onde.status === "RESERVADO" || onde.status === "EM_TRANSITO" ? "preso" : "outraBase", onde };
  }
  const todos = planilhas.flatMap((p) => p.itens.map((i) => situacao(p, i)));
  const conta = (tipo: Situacao["tipo"]) => todos.filter((s) => s.tipo === tipo).length;
  const semBase = planilhas.some((p) => !p.baseId);

  async function enviarFotos(i: Item) {
    const ids: string[] = [];
    for (const f of i.fotos) {
      const corpo = new FormData();
      corpo.set("arquivo", new File([f.blob], "foto.jpg", { type: "image/jpeg" }));
      const r = await fetch("/api/ativos/fotos", { method: "POST", body: corpo });
      if (!r.ok) throw new Error("foto");
      ids.push(((await r.json()) as { id: string }).id);
    }
    return ids;
  }

  async function gravar() {
    let falhou = false;
    const total = { novos: 0, atualizados: 0, mudaram: 0, iguais: 0, pendentes: 0, erros: [] as string[] };
    setAvisos([]);
    try {
      for (const p of planilhas) {
        const linhas = p.itens.map((i) => ({ i, s: situacao(p, i) }));
        const gravaveis = linhas.filter(({ i, s }) => s.tipo === "novo" || s.tipo === "atualizar" || (s.tipo === "outraBase" && i.mudarBase));
        const pendentes = linhas.filter(({ s }) => s.tipo === "pendencia");
        // Fotos: algumas por vez, para não travar a internet da base.
        const ids = new Map<string, string[]>();
        const fila = [...gravaveis, ...pendentes];
        const quantos = fila.length;
        setProgresso(t("ativos.importar.enviando", { arquivo: p.arquivo, n: 0, total: quantos }));
        marcarArquivo(p.origem, { estado: "gravando", n: 0, total: quantos });
        await Promise.all(
          Array.from({ length: ENVIOS_JUNTOS }, async () => {
            for (let x = fila.shift(); x; x = fila.shift()) {
              // Ativo que já tem foto fica com a dele: não manda de novo.
              ids.set(x.i.key, x.s.onde?.temFoto ? [] : await enviarFotos(x.i));
              setProgresso(t("ativos.importar.enviando", { arquivo: p.arquivo, n: ids.size, total: quantos }));
              marcarArquivo(p.origem, { n: ids.size });
            }
          }),
        );
        const comuns = (i: Item) => ({ serie: i.serie, local: i.local, estado: i.estado, observacao: i.observacao, fotoIds: ids.get(i.key) ?? [] });
        const itens = gravaveis.map(({ i }) => ({ plaqueta: i.plaqueta, tipoId: i.tipoId, mudarBase: i.mudarBase, ...comuns(i) }));
        for (let n = 0; n === 0 || n < itens.length; n += PEDACO) {
          const ultimo = n + PEDACO >= itens.length;
          const r = await importarAtivosAction({
            baseId: p.baseId,
            arquivo: p.arquivo,
            responsavel: p.responsavel.slice(0, 300) || null,
            itens: itens.slice(n, n + PEDACO),
            pendencias: ultimo ? pendentes.map(({ i, s }) => ({ nome: i.nome, tipoId: i.tipoId || null, motivo: s.tipo === "pendencia" ? s.motivo : "SEM_PLAQUETA", lida: i.lida || null, linha: i.linha, ...comuns(i) })) : null,
          });
          if (r.error) throw new Error(tm(r.error));
          for (const x of r.resultados ?? []) {
            if (x.resultado === "novo") total.novos += 1;
            else if (x.resultado === "atualizado") total.atualizados += 1;
            else if (x.resultado === "mudou") total.mudaram += 1;
            else if (x.resultado === "igual") total.iguais += 1;
            else total.erros.push(tm(x.erro ?? ""));
          }
        }
        total.pendentes += pendentes.length;
        for (const i of p.itens) for (const f of i.fotos) URL.revokeObjectURL(f.url);
        // Planilha pronta sai da tela: se a próxima falhar, esta não é enviada de novo.
        setPlanilhas((ps) => ps.filter((x) => x.key !== p.key));
        // Arquivo com várias abas só fica "gravada" quando a última aba dele termina.
        if (!planilhas.some((x) => x.origem === p.origem && x.key !== p.key && planilhas.indexOf(x) > planilhas.indexOf(p))) marcarArquivo(p.origem, { estado: "gravada" });
      }
    } catch (e) {
      falhou = true;
      setAvisos([e instanceof Error && e.message && e.message !== "foto" ? e.message : t("ativos.importar.erroEnvio")]);
    }
    // Falhou antes de gravar qualquer coisa: só o aviso, sem "Pronto".
    setFim(falhou && !(total.novos + total.atualizados + total.mudaram + total.iguais) ? null : total);
    setProgresso("");
    if (!naTelaDeImportar()) mudarImportacao({ aviso: "gravadas" });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input
            ref={entrada}
            type="file"
            accept=".xlsx"
            multiple
            className="sr-only"
            aria-label={t("ativos.importar.escolher")}
            onChange={(e) => {
              const fs = [...(e.target.files ?? [])];
              e.target.value = "";
              if (fs.length) void ler(fs);
            }}
          />
          <Button type="button" variant={planilhas.length ? "outline" : "default"} disabled={ocupado} onClick={() => entrada.current?.click()}>
            <Upload /> {t("ativos.importar.escolher")}
          </Button>
          <Button asChild variant="ghost">
            <a href="/api/modelos/ativos" download>
              <Download /> {t("ativos.importar.modelo")}
            </a>
          </Button>
          <div role="status" className="text-sm text-muted-foreground">
            <p>{progresso || t("ativos.importar.ajuda")}</p>
            {ocupado && <p className="text-xs">{t("ativos.importar.segundoPlano")}</p>}
          </div>
        </CardContent>
      </Card>

      {arquivos.length > 0 && (
        <Card>
          <CardContent>
            <ul className="divide-y text-sm">
              {arquivos.map((a) => (
                <li key={a.nome} className="flex items-center gap-2 py-1.5">
                  {a.estado === "lendo" || a.estado === "gravando" ? (
                    <LoaderCircle className="size-4 shrink-0 animate-spin text-primary" />
                  ) : a.estado === "fila" ? (
                    <Clock className="size-4 shrink-0 text-muted-foreground" />
                  ) : a.estado === "erro" ? (
                    <TriangleAlert className="size-4 shrink-0 text-destructive" />
                  ) : (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                  <span className={cn("shrink-0 text-xs", a.estado === "erro" ? "text-destructive" : "text-muted-foreground")}>
                    {t(`ativos.importar.situacaoArquivo.${a.estado}`, { n: a.n ?? 0, total: a.total ?? 0 })}
                    {a.estado === "lida" && (a.abas ?? 1) > 1 && ` · ${t("ativos.importar.abas", { n: a.abas ?? 1 })}`}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {avisos.map((a) => (
        <Alert key={a} variant="destructive">
          <AlertDescription>{a}</AlertDescription>
        </Alert>
      ))}

      {fim && (
        <Alert>
          <AlertDescription className="space-y-2 text-foreground">
            <p className="font-medium">{t("ativos.importar.fim", { novos: fim.novos, atualizados: fim.atualizados, mudaram: fim.mudaram, iguais: fim.iguais, pendentes: fim.pendentes })}</p>
            {fim.erros.map((e) => (
              <p key={e} className="text-destructive">
                {e}
              </p>
            ))}
            <p className="flex gap-4">
              <Link href="/ativos" className="underline">
                {t("ativos.importar.verAtivos")}
              </Link>
              {fim.pendentes > 0 && (
                <Link href="/ativos/pendencias" className="underline">
                  {t("ativos.pendencias.titulo")}
                </Link>
              )}
            </p>
          </AlertDescription>
        </Alert>
      )}

      {planilhas.length > 0 && !ocupado && (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background/95 p-3 backdrop-blur">
          {(["novo", "atualizar", "outraBase", "preso", "pendencia"] as const)
            .filter((s) => conta(s) > 0)
            .map((s) => (
              <Badge key={s} variant="outline" className={COR[s]}>
                {t(`ativos.importar.resumo.${s}`, { n: conta(s) })}
              </Badge>
            ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soPendencias} onChange={(e) => setSoPendencias(e.target.checked)} /> {t("ativos.importar.soPendencias")}
          </label>
          <Button type="button" className="ml-auto" disabled={semBase} onClick={() => void gravar()}>
            {t("ativos.importar.gravar")}
          </Button>
          {semBase && <p className="w-full text-sm text-destructive">{t("ativos.importar.faltaBase")}</p>}
        </div>
      )}

      {planilhas.map((p) => (
        <Card key={p.key}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <FileSpreadsheet className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-words">{p.arquivo}</span>
              <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" disabled={ocupado} aria-label={t("ativos.importar.tirar")} onClick={() =>
                  mudarImportacao((e) => {
                    const resto = e.planilhas.filter((x) => x.key !== p.key);
                    return { planilhas: resto, arquivos: e.arquivos.filter((x) => x.nome !== p.origem || resto.some((r) => r.origem === p.origem)) };
                  })
                }>
                <X />
              </Button>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <div className="w-72 max-w-full">
                <SelectBox value={p.baseId} disabled={ocupado} aria-label={t("ativos.campo.base")} onValueChange={(v) => setPlanilhas((ps) => ps.map((x) => (x.key === p.key ? { ...x, baseId: v } : x)))}>
                  <option value="" disabled>
                    {t("ativos.importar.escolhaBase")}
                  </option>
                  {bases.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </SelectBox>
              </div>
              <span className="text-muted-foreground">{t("ativos.importar.naPlanilha", { base: p.baseLida || "—", pessoa: p.responsavel || "—" })}</span>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {p.itens
                .map((i) => ({ i, s: situacao(p, i) }))
                .filter(({ s }) => !soPendencias || s.tipo === "pendencia")
                .map(({ i, s }) => (
                  <li key={i.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-3 lg:grid-cols-[9rem_minmax(0,1fr)_15rem_15rem]">
                    <div className="flex gap-1">
                      {i.fotos.slice(0, 2).map((f) => (
                        <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={f.url} alt={t("ativos.separar.fotoDe", { tipo: i.nome })} className="size-16 rounded-md border object-cover" />
                        </a>
                      ))}
                    </div>
                    <div className="min-w-0 space-y-1 text-sm">
                      <p className="font-medium break-words">{i.nome}</p>
                      <SelectBox value={i.tipoId} disabled={ocupado} aria-label={t("ativos.campo.tipo")} onValueChange={(v) => mudar(i.key, { tipoId: v })}>
                        <option value="" disabled>
                          {t("ativos.importar.qualTipo")}
                        </option>
                        {tipos.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.nome}
                          </option>
                        ))}
                      </SelectBox>
                      <p className="text-xs break-words text-muted-foreground">
                        {[t("ativos.importar.linha", { n: i.linha }), i.local, i.estado && t(`ativos.estado.${i.estado}`), i.serie && `S/N ${i.serie}`, i.observacao].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="col-span-2 space-y-1 text-xs lg:col-span-1">
                      <Input
                        value={i.plaqueta}
                        disabled={ocupado}
                        onChange={(e) => corrigir(i, e.target.value)}
                        placeholder={t("ativos.importar.semPlaqueta")}
                        aria-label={t("ativos.separar.plaquetaDe", { tipo: i.nome })}
                        autoComplete="off"
                        className={cn("font-mono uppercase placeholder:font-sans placeholder:normal-case", i.motivo && "border-warning")}
                      />
                      {i.foto && <p className="text-success">{t(`ativos.importar.foto.${i.foto}`)}</p>}
                      {i.foto === "LIDA" && i.lida && <p className="text-muted-foreground">{t("ativos.importar.estavaEscrito", { texto: i.lida })}</p>}
                      {i.sugestao && (
                        <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={() => corrigir(i, i.sugestao!)}>
                          {t(i.motivo === "SUSPEITA" ? "ativos.importar.usarSugestao" : "ativos.importar.usarFoto", { plaqueta: i.sugestao })}
                        </Button>
                      )}
                      {i.motivo === "DIVERGENTE" && plaquetaPadrao(i.plaqueta) && (
                        <Button type="button" variant="ghost" size="sm" disabled={ocupado} onClick={() => corrigir(i, i.plaqueta)}>
                          {t("ativos.importar.manter")}
                        </Button>
                      )}
                    </div>
                    <div className="col-span-2 space-y-1 text-xs lg:col-span-1">
                      <Badge variant="outline" className={cn("h-auto whitespace-normal", COR[s.tipo])}>
                        {s.tipo === "pendencia" && <TriangleAlert />}
                        {s.tipo === "pendencia" ? t(`ativos.motivo.${s.motivo}`) : t(`ativos.importar.situacao.${s.tipo}`, { base: s.onde?.base ?? "" })}
                      </Badge>
                      {s.tipo === "outraBase" && (
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={i.mudarBase} disabled={ocupado} onChange={(e) => mudar(i.key, { mudarBase: e.target.checked })} /> {t("ativos.importar.mudarBase")}
                        </label>
                      )}
                      {s.onde && s.onde.tipo !== tipos.find((x) => x.id === i.tipoId)?.nome && <p className="text-warning">{t("ativos.importar.tipoNoSistema", { tipo: s.onde.tipo })}</p>}
                    </div>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

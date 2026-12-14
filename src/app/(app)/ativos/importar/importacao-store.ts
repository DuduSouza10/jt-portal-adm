"use client";

import { useSyncExternalStore } from "react";
import type { NoSistema, Planilha } from "./importador";

/**
 * A6: o estado da importação fica fora da tela, no navegador. Assim a pessoa pode ir para Solicitações (ou qualquer
 * outra tela do sistema) enquanto as planilhas são lidas e gravadas, e ao voltar encontra tudo onde parou.
 * Só fechar ou recarregar a aba interrompe (o aviso do navegador pede confirmação).
 */
export type Fim = { novos: number; atualizados: number; mudaram: number; iguais: number; pendentes: number; erros: string[] };
/** Situação de cada arquivo escolhido, para a lista do topo. */
export type Arquivo = { nome: string; estado: "fila" | "lendo" | "lida" | "erro" | "gravando" | "gravada"; n?: number; total?: number; /** Abas de inventário (uma por base). */ abas?: number };
export type Estado = {
  arquivos: Arquivo[];
  planilhas: Planilha[];
  noSistema: Record<string, NoSistema>;
  progresso: string;
  avisos: string[];
  fim: Fim | null;
  /** Terminou com a pessoa em outra tela: o balão avisa até ela voltar à importação. */
  aviso: "lidas" | "gravadas" | null;
};

const INICIAL: Estado = { arquivos: [], planilhas: [], noSistema: {}, progresso: "", avisos: [], fim: null, aviso: null };
let estado = INICIAL;
const ouvintes = new Set<() => void>();

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

export function useImportacao() {
  return useSyncExternalStore(assinar, () => estado, () => INICIAL);
}

export function mudarImportacao(patch: Partial<Estado> | ((e: Estado) => Partial<Estado>)) {
  estado = { ...estado, ...(typeof patch === "function" ? patch(estado) : patch) };
  for (const f of ouvintes) f();
}

/** Setter no formato do useState, para o importador. */
export function campo<K extends keyof Estado>(k: K) {
  return (v: Estado[K] | ((atual: Estado[K]) => Estado[K])) =>
    mudarImportacao((e) => ({ [k]: typeof v === "function" ? (v as (atual: Estado[K]) => Estado[K])(e[k]) : v }) as Partial<Estado>);
}

/** Muda a situação de um arquivo da lista. */
export function marcarArquivo(nome: string, a: Partial<Arquivo>) {
  mudarImportacao((e) => ({ arquivos: e.arquivos.map((x) => (x.nome === nome ? { ...x, ...a } : x)) }));
}

/** A tela da importação está aberta agora? (para decidir se o balão avisa quando terminar) */
export const naTelaDeImportar = () => typeof window !== "undefined" && window.location.pathname === "/ativos/importar";

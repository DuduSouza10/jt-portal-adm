/** Regras puras da importação da planilha de inventário. Testadas em importacao-rules.test.ts. */
import { normalizarPlaqueta, type AtivoEstado } from "./rules";

export const MOTIVOS = ["SEM_PLAQUETA", "SUSPEITA", "DIVERGENTE", "REPETIDA", "SEM_TIPO"] as const;
export type Motivo = (typeof MOTIVOS)[number];

/** Maiúsculas, sem acento e sem a parte em chinês ("MICROONDAS 微波炉" → "MICROONDAS"). */
export const limpar = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();

/** Como o pessoal escreve → descrição oficial. A ordem importa. */
const SINONIMOS: [RegExp, string][] = [
  [/^(PDA|COLETOR|BIPE)/, "PDA"],
  [/^NOTE ?BOOK|^LAPTOP/, "NOTEBOOK"],
  [/^(CPU|DESKTOP|COMPUTADOR|GABINETE)/, "CPU"],
  [/^(TELA|M[OU]NITOR)/, "MONITOR DE VIDEO"],
  [/^IMPRESS/, "IMPRESSORA"],
  [/^MESA/, "MESA"],
  [/^CADEIRA/, "CADEIRA"],
  [/^ARMARIO/, "ARMÁRIO"],
  [/^FRIGOBAR|^GELADEIRA.*PEQ/, "FRIGOBAR"],
  [/^(GELADEIRA|REFRIGERADOR)/, "REFRIGERADOR"],
  [/^MICRO ?-?O?NDAS/, "MICROONDAS"],
  [/^(BEBEDOURO|PURIFICADOR)/, "BEBEDOURO"],
  [/^TABLET/, "TABLET"],
  [/^(CELULAR|SMARTPHONE)/, "CELULAR"],
  [/\bDVR\b|\bNVR\b|^GRAVADOR/, "GRAVADOR DE VIDEO (DVR)"],
  [/^CAMERA/, "CAMERA DE SEGURANÇA"],
  [/^CONTROLADOR.*ACESSO/, "CONTROLADOR DE ACESSO"],
  [/^VENTILADOR/, "VENTILADOR"],
  [/^NO ?-?BREAK/, "NOBREAK"],
  [/^CARRINHO/, "CARRINHO"],
  [/^TECLADO/, "TECLADO"],
  [/^(ESTANTE|PRATELEIRA)/, "ESTANTE"],
  [/^ESTEIRA/, "ESTEIRA"],
  [/^(MANGA ?PALL?ETE?|PALETEIRA)/, "MANGA PALETE"],
];

/** "GELADEIRA", "TELA PC", "PDA 1", "NOTEBOOK FULANO" → o tipo oficial, ou null. */
export function reconhecerTipo<T extends { nome: string }>(nome: string, tipos: T[]): T | null {
  const n = limpar(nome).replace(/^\d+ (?=[A-Z])/, "");
  const oficial = SINONIMOS.find(([re]) => re.test(n))?.[1];
  return tipos.find((t) => limpar(t.nome) === n) ?? tipos.find((t) => t.nome === oficial) ?? null;
}

/** "Bom / 良好" → BOM. "Ruim" não existe no sistema: vira Regular. Em branco = null (não muda o que já está). */
export function reconhecerEstado(s: string): AtivoEstado | null {
  const n = limpar(s);
  if (/^NOV/.test(n)) return "NOVO";
  if (/^(BOM|BOA)/.test(n)) return "BOM";
  if (/^(REGULAR|RUIM|PESSIMO)/.test(n)) return "REGULAR";
  if (/MANUTEN/.test(n)) return "EM_MANUTENCAO";
  if (/SUCATA/.test(n)) return "SUCATA";
  return null;
}

/** "Sem identificação" e parecidos não são número de série nem plaqueta. */
export const semNumero = (s: string) => /^(|SEM\b.*|NAO\b.*|N\/?A|S\/?N|X+|-+|\.+|NENHUM.*)$/.test(limpar(s));

/** Toda etiqueta da J&T tem 10 caracteres: 2 ou 3 letras e números (HQ00001234, SP04000001, ABC1100001). */
export const plaquetaPadrao = (p: string) => p.length === 10 && /^[A-Z]{2,3}\d+$/.test(p);

export type Conciliada = { plaqueta: string; motivo: Motivo | null; /** Número que pode ser o certo. */ sugestao: string | null; /** CONFIRMADA: o QR da foto é igual ao digitado. LIDA: o número veio da foto. */ foto: "CONFIRMADA" | "LIDA" | null };

/** Junta o que foi digitado com o QR lido nas fotos da linha. */
export function conciliarPlaqueta(digitada: string, qrs: string[]): Conciliada {
  const lidos = [...new Set(qrs.map(normalizarPlaqueta).filter(plaquetaPadrao))];
  const p = semNumero(digitada) ? "" : normalizarPlaqueta(limpar(digitada));
  if (p && lidos.includes(p)) return { plaqueta: p, motivo: null, sugestao: null, foto: "CONFIRMADA" };
  if (lidos.length === 1 && !p) return { plaqueta: lidos[0], motivo: null, sugestao: null, foto: "LIDA" };
  // Faltou zero: HQ0001234 → HQ00001234. Só com 2 letras, em que o miolo é completado com zeros.
  const m = /^([A-Z]{2})(\d{5,7})$/.exec(p);
  const comZeros = m ? m[1] + m[2].padStart(8, "0") : null;
  if (comZeros && lidos.includes(comZeros)) return { plaqueta: comZeros, motivo: null, sugestao: null, foto: "LIDA" };
  if (lidos.length && p) return { plaqueta: p, motivo: "DIVERGENTE", sugestao: lidos[0], foto: null };
  if (!p) return { plaqueta: "", motivo: "SEM_PLAQUETA", sugestao: lidos[0] ?? null, foto: null };
  if (!plaquetaPadrao(p)) return { plaqueta: p, motivo: "SUSPEITA", sugestao: comZeros, foto: null };
  return { plaqueta: p, motivo: null, sugestao: null, foto: null };
}

const pedacos = (s: string) => limpar(s).split(/[^A-Z0-9]+/).filter(Boolean);

/** Sobra do nome da aba depois de "Inventário" ("Inventário CGE" → "CGE"). Vazio se a aba não diz a base. */
export const baseDaAba = (aba: string) => (/^INVENTARIO\b/.test(limpar(aba)) ? limpar(aba).replace(/^INVENTARIO\b[^A-Z0-9]*/, "").replace(/\b(DE|ATIVOS?|20\d\d)\b/g, "").trim() : "");

/** Base da planilha: o campo "BASE" ("AGD -SP", "RAO - 03") ou, se vier em branco, o nome do arquivo. Na dúvida, null. */
export function reconhecerBase<B extends { code: string }>(campo: string, arquivo: string, bases: B[]): B | null {
  const conjunto = (b: B) => pedacos(b.code);
  const unica = (l: B[]) => (l.length === 1 ? l[0] : null);
  const c = pedacos(campo);
  if (c.length) {
    const igual = unica(bases.filter((b) => conjunto(b).length === c.length && conjunto(b).every((x) => c.includes(x))));
    if (igual) return igual;
    // Faltou a UF: "RAO - 03" → RAO-03-SP.
    const semUf = unica(bases.filter((b) => conjunto(b).length === c.length + 1 && c.every((x) => conjunto(b).includes(x))));
    if (semUf) return semUf;
  }
  const a = pedacos(arquivo.replace(/\.xlsx.*$/i, ""));
  const noNome = bases.filter((b) => conjunto(b).length > 1 && conjunto(b).every((x) => a.includes(x)));
  const maior = Math.max(0, ...noNome.map((b) => conjunto(b).length));
  return unica(noNome.filter((b) => conjunto(b).length === maior));
}

/**
 * Ativos (patrimônio) no resumo mensal (S29). PURO, testado em resumo-ativos.test.ts.
 * A quantidade por base é a do FIM do mês escolhido: a reunião de um mês acontece no mês seguinte, com ativos já trocados.
 */
export type AtivosDoResumo = {
  bases: { code: string; almoxarifado: boolean }[];
  /** Ativos já cadastrados no fim do mês, com a base de agora. */
  ativos: { id: string; tipo: string; base: string; novoNoMes: boolean }[];
  /** Trocas de base DEPOIS do fim do mês, da mais antiga para a mais nova. */
  trocasDepois: { ativoId: string; baseAntes: string | null; baseDepois: string }[];
  /** Ativos que saíram em pedidos enviados no mês. */
  envios: { tipo: string; de: string | null; para: string }[];
  enviadosAntes: number;
  /** Trocas de base feitas pela planilha de inventário no mês. */
  inventario: number;
  /** Situação de agora. */
  pendencias: { base: string; motivo: string }[];
};

type Contagem = { nome: string; n: number };
const contar = (xs: string[]): Contagem[] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome));
};

const COLUNAS = 7;

export function resumoAtivos(d: AtivosDoResumo) {
  const almox = new Map(d.bases.map((b) => [b.code, b.almoxarifado]));
  // A primeira troca depois do fim do mês diz onde o ativo estava naquele dia.
  const naquelaData = new Map<string, string>();
  for (const x of d.trocasDepois) if (x.baseAntes && x.baseAntes !== x.baseDepois && !naquelaData.has(x.ativoId)) naquelaData.set(x.ativoId, x.baseAntes);
  const ativos = d.ativos.map((a) => ({ ...a, base: naquelaData.get(a.id) ?? a.base })).filter((a) => almox.has(a.base));

  const tipos = contar(ativos.map((a) => a.tipo));
  const colunas = tipos.slice(0, COLUNAS).map((x) => x.nome);
  const semPlaqueta = d.pendencias.filter((p) => p.motivo === "SEM_PLAQUETA");
  const conferir = d.pendencias.filter((p) => p.motivo !== "SEM_PLAQUETA");
  const linha = (base: string, dela: (code: string) => boolean) => {
    const meus = ativos.filter((a) => dela(a.base));
    const qtds = colunas.map((c) => meus.filter((a) => a.tipo === c).length);
    return {
      base,
      qtds,
      outros: meus.length - qtds.reduce((s, q) => s + q, 0),
      total: meus.length,
      semPlaqueta: semPlaqueta.filter((p) => dela(p.base)).length,
      conferir: conferir.filter((p) => dela(p.base)).length,
    };
  };
  const linhas = d.bases
    .map((b) => linha(b.code, (c) => c === b.code))
    .filter((l) => l.total || l.semPlaqueta || l.conferir)
    .sort((a, b) => b.total - a.total || b.semPlaqueta - a.semPlaqueta || a.base.localeCompare(b.base));

  const noAlmoxarifado = ativos.filter((a) => almox.get(a.base)).length;
  return {
    temDados: ativos.length + d.pendencias.length + d.envios.length > 0,
    total: ativos.length,
    noAlmoxarifado,
    nasBases: ativos.length - noAlmoxarifado,
    novos: ativos.filter((a) => a.novoNoMes).length,
    enviados: d.envios.length,
    enviadosAntes: d.enviadosAntes,
    inventario: d.inventario,
    semPlaqueta: semPlaqueta.length,
    conferir: conferir.length,
    tipos,
    /** Bases com mais ativos, sem os almoxarifados (lá é estoque). */
    basesComMais: linhas.filter((l) => l.total && !almox.get(l.base)).map((l) => ({ nome: l.base, n: l.total })),
    basesSemPlaqueta: contar(semPlaqueta.map((p) => p.base)),
    tiposEnviados: contar(d.envios.map((e) => e.tipo)),
    destinos: contar(d.envios.map((e) => e.para)).map((x) => {
      const dela = d.envios.filter((e) => e.para === x.nome);
      return { base: x.nome, n: x.n, tipos: contar(dela.map((e) => e.tipo)), origens: contar(dela.flatMap((e) => (e.de ? [e.de] : []))).map((o) => o.nome) };
    }),
    colunas,
    linhas,
    somas: linha("", () => true),
  };
}
export type ResumoAtivos = ReturnType<typeof resumoAtivos>;

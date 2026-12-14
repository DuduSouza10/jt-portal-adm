/**
 * Lê a planilha de inventário de ativos (modelo "Preencher 填写") com as fotos. Roda no navegador: o arquivo passa de
 * 100 MB por causa das fotos e não caberia num envio ao servidor. As fotos vêm de três jeitos, conforme o programa:
 * soltas sobre a célula (Excel), dentro da célula (Excel novo, "richData") e dentro da célula do WPS ("DISPIMG").
 */
import { strFromU8, unzipSync } from "fflate";

export type LinhaPlanilha = { linha: number; nome: string; plaqueta: string; serie: string; local: string; estado: string; observacao: string; fotos: string[] };
export type PlanilhaAtivos = { /** Nome da aba. */ aba: string; /** Título acima do cabeçalho ("INVENTÁRIO ... MG CGE"), ajuda a achar a base. */ titulo: string; /** Tem coluna de foto. */ comFotos: boolean; base: string; responsavel: string; linhas: LinhaPlanilha[]; /** Bytes de uma foto (só descompacta quando pede). */ foto: (caminho: string) => Uint8Array | null };

export class PlanilhaInvalida extends Error {}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const texto = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (t, e: string) => (e[0] === "#" ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTIDADES[e] ?? t)));
const attr = (tag: string, nome: string) => {
  const m = new RegExp(`(?:^|\\s)${nome}="([^"]*)"`).exec(tag);
  return m ? texto(m[1]) : undefined;
};
const todos = (xml: string, re: RegExp) => [...xml.matchAll(re)];
const simples = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/** "../media/a.png" a partir de "xl/drawings/drawing1.xml" → "xl/media/a.png". */
function resolver(de: string, alvo: string) {
  if (alvo.startsWith("/")) return alvo.slice(1);
  const partes = de.split("/").slice(0, -1);
  for (const p of alvo.split("/")) {
    if (p === "..") partes.pop();
    else if (p !== ".") partes.push(p);
  }
  return partes.join("/");
}

/** Só a primeira aba reconhecida (o modelo do Supply Dock tem uma só). */
export function lerPlanilhaAtivos(bytes: Uint8Array): PlanilhaAtivos {
  return lerAbasAtivos(bytes)[0];
}

/**
 * Todas as abas de inventário do arquivo ("Inventário CGE", "Inventário CHV"...), uma planilha por aba. Se alguma aba
 * tem coluna de foto, as abas sem foto (ex.: "Cadastro de ativos", a lista geral) ficam de fora.
 */
export function lerAbasAtivos(bytes: Uint8Array): PlanilhaAtivos[] {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/i.test(f.name) });
  } catch {
    throw new PlanilhaInvalida("arquivo");
  }
  const xml = (nome: string) => (zip[nome] ? strFromU8(zip[nome]) : "");
  /** Id da relação → caminho do arquivo. */
  const relacoes = (de: string) => {
    const i = de.lastIndexOf("/");
    const rels = xml(`${de.slice(0, i)}/_rels/${de.slice(i + 1)}.rels`);
    return new Map(todos(rels, /<Relationship\b([^>]*)>/g).map((m) => [attr(m[1], "Id") ?? "", { tipo: attr(m[1], "Type") ?? "", alvo: resolver(de, attr(m[1], "Target") ?? "") }]));
  };

  const compartilhados = todos(xml("xl/sharedStrings.xml"), /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g).map((m) =>
    todos(m[1].replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g).map((t) => texto(t[1])).join(""),
  );

  // Nome de cada aba, na ordem do arquivo.
  const relLivro = relacoes("xl/workbook.xml");
  const nomes = new Map(todos(xml("xl/workbook.xml"), /<(?:\w+:)?sheet\b([^>]*)>/g).map((m) => [relLivro.get(attr(m[1], "r:id") ?? "")?.alvo ?? "", attr(m[1], "name") ?? ""]));
  const ordem = [...nomes.keys()].filter((n) => zip[n]);
  const folhas = ordem.length ? ordem : Object.keys(zip).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort();
  const abas: PlanilhaAtivos[] = [];

  for (const folha of folhas) {
    // Células: coluna → texto, e o "vm" (foto dentro da célula do Excel novo).
    const linhas = new Map<number, Map<string, { v: string; vm?: number }>>();
    for (const m of todos(xml(folha), /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /^([A-Z]+)(\d+)$/.exec(attr(m[1], "r") ?? "");
      if (!ref) continue;
      const bruto = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(m[2] ?? "")?.[1];
      const embutido = todos(m[2] ?? "", /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g).map((t) => texto(t[1])).join("");
      const v = attr(m[1], "t") === "s" ? (compartilhados[Number(bruto)] ?? "") : bruto !== undefined ? texto(bruto) : embutido;
      const vm = attr(m[1], "vm");
      const n = Number(ref[2]);
      if (!linhas.has(n)) linhas.set(n, new Map());
      linhas.get(n)!.set(ref[1], { v: v.trim(), ...(vm && { vm: Number(vm) }) });
    }

    // Cabeçalho: a linha que tem "ATIVO" e "PATRIMÔNIO" em colunas diferentes.
    const col: Partial<Record<"nome" | "plaqueta" | "serie" | "local" | "estado" | "observacao" | "marca" | "usuario" | "responsavel", string>> = {};
    const colFotos: string[] = [];
    let cabecalho = 0;
    for (const [n, cels] of [...linhas].sort((a, b) => a[0] - b[0])) {
      const t = [...cels].map(([c, x]) => [c, simples(x.v)] as const);
      const achar = (re: RegExp) => t.find(([, s]) => s.length < 60 && re.test(s))?.[0];
      const plaqueta = achar(/PATRIM|PLAQUETA/);
      const nome = t.find(([c, s]) => c !== plaqueta && s.length < 60 && /^(ATIVO|DESCRICAO|BEM)\b/.test(s))?.[0];
      if (!plaqueta || !nome) continue;
      Object.assign(col, { nome, plaqueta, serie: achar(/SERIE/), local: achar(/^LOCAL/), estado: achar(/^ESTADO/), observacao: achar(/^OBSERVA/), marca: achar(/^MARCA/), usuario: achar(/^USUARIO/), responsavel: achar(/^RESPONSAVEL/) });
      colFotos.push(...t.filter(([, s]) => /^FOTO/.test(s)).map(([c]) => c));
      cabecalho = n;
      break;
    }
    if (!cabecalho) continue;

    /** Valor à direita de um rótulo do topo ("BASE / 站点" → "AGD-SP"). */
    const topo = (rotulo: RegExp) => {
      for (const [n, cels] of linhas) {
        if (n >= cabecalho) continue;
        const cs = [...cels];
        const i = cs.findIndex(([, x]) => rotulo.test(simples(x.v)) && x.v.length < 40);
        if (i >= 0) return cs.slice(i + 1).find(([, x]) => x.v && x.v.length < 80)?.[1].v ?? "";
      }
      return "";
    };

    const fotos = new Map<number, Set<string>>();
    const addFoto = (linha: number, caminho?: string) => {
      if (!caminho) return;
      if (!fotos.has(linha)) fotos.set(linha, new Set());
      fotos.get(linha)!.add(caminho);
    };
    // 1) Soltas sobre a planilha: vale a linha do meio da foto.
    for (const rel of relacoes(folha).values()) {
      if (!/\/drawing$/.test(rel.tipo)) continue;
      const imagens = relacoes(rel.alvo);
      for (const m of todos(xml(rel.alvo), /<(?:\w+:)?(?:twoCell|oneCell)Anchor\b[\s\S]*?<\/(?:\w+:)?(?:twoCell|oneCell)Anchor>/g)) {
        const rows = todos(m[0], /<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/g).map((r) => Number(r[1]));
        const id = attr(/<(?:\w+:)?blip\b([^>]*)>/.exec(m[0])?.[1] ?? "", "r:embed");
        if (id && rows.length) addFoto(Math.floor((rows[0] + rows[rows.length - 1]) / 2) + 1, imagens.get(id)?.alvo);
      }
    }
    // 2) WPS: =DISPIMG("ID_...") aponta para xl/cellimages.xml.
    const wps = new Map<string, string | undefined>();
    const relWps = relacoes("xl/cellimages.xml");
    for (const m of todos(xml("xl/cellimages.xml"), /<(?:\w+:)?cNvPr\b([^>]*)>[\s\S]*?<(?:\w+:)?blip\b([^>]*)>/g)) wps.set(attr(m[1], "name") ?? "", relWps.get(attr(m[2], "r:embed") ?? "")?.alvo);
    // 3) Excel novo: vm → metadata → valor → imagem.
    const bk = (bloco: string) => todos(new RegExp(`<${bloco}\\b[\\s\\S]*?</${bloco}>`).exec(xml("xl/metadata.xml"))?.[0] ?? "", /<bk>([\s\S]*?)<\/bk>/g).map((m) => m[1]);
    const valores = bk("valueMetadata").map((b) => Number(attr(/<rc\b([^>]*)>/.exec(b)?.[1] ?? "", "v")));
    const futuros = bk("futureMetadata").map((b) => Number(attr(/<\w+:rvb\b([^>]*)>/.exec(b)?.[1] ?? "", "i")));
    const ricos = todos(xml("xl/richData/rdrichvalue.xml"), /<rv\b[^>]*>\s*<v>(\d+)<\/v>/g).map((m) => Number(m[1]));
    const relRico = relacoes("xl/richData/richValueRel.xml");
    const alvosRicos = todos(xml("xl/richData/richValueRel.xml"), /<rel\b([^>]*)>/g).map((m) => relRico.get(attr(m[1], "r:id") ?? "")?.alvo);
    for (const [n, cels] of linhas) {
      if (n <= cabecalho) continue;
      for (const [c, x] of cels) {
        if (colFotos.length && !colFotos.includes(c)) continue;
        const id = /DISPIMG\("([^"]+)"/.exec(x.v)?.[1];
        if (id) addFoto(n, wps.get(id));
        if (x.vm) addFoto(n, alvosRicos[ricos[futuros[valores[x.vm - 1]]]]);
      }
    }

    const v = (cels: Map<string, { v: string }>, c?: string) => (c ? (cels.get(c)?.v ?? "") : "").replace(/[\s\u00a0]+/g, " ").trim();
    const dados = [...linhas].filter(([n, cels]) => n > cabecalho && v(cels, col.nome)).sort((a, b) => a[0] - b[0]);
    // Sem "RESPONSÁVEL" no topo: o nome que mais aparece na coluna de responsável.
    const contagem = new Map<string, number>();
    for (const [, c] of dados) {
      const r = v(c, col.responsavel);
      if (r) contagem.set(r, (contagem.get(r) ?? 0) + 1);
    }
    const maisComum = [...contagem].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    // Sem coluna de observação: marca e usuário entram nela, para não se perderem.
    const obs = (c: Map<string, { v: string }>) =>
      v(c, col.observacao) || [v(c, col.marca) && `Marca: ${v(c, col.marca)}`, v(c, col.usuario) && `Usuário: ${v(c, col.usuario)}`].filter(Boolean).join(" · ");
    const titulo = [...linhas].filter(([n]) => n < cabecalho).flatMap(([, c]) => [...c.values()].map((x) => x.v)).find((x) => x.length >= 10 && x.length < 200) ?? "";
    abas.push({
      aba: nomes.get(folha) ?? "",
      titulo,
      comFotos: colFotos.length > 0,
      base: topo(/^BASE\b/),
      responsavel: topo(/^RESPONSAVEL\b/) || maisComum,
      linhas: dados.map(([linha, c]) => ({ linha, nome: v(c, col.nome), plaqueta: v(c, col.plaqueta), serie: v(c, col.serie), local: v(c, col.local), estado: v(c, col.estado), observacao: obs(c), fotos: [...(fotos.get(linha) ?? [])] })),
      foto: (caminho) => unzipSync(bytes, { filter: (f) => f.name === caminho })[caminho] ?? null,
    });
  }
  if (!abas.length) throw new PlanilhaInvalida("modelo");
  return abas.some((a) => a.comFotos) ? abas.filter((a) => a.comFotos) : abas;
}

/**
 * Ativos no pedido de insumos (piloto) contra um PostgreSQL real: pedir → aprovar → separar com plaqueta e foto →
 * enviar (troca base e responsável) → receber → voltar etapa. Rode com npm run test:integration.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import type { AtivoEstado, AtivoStatus } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { resumoMensal } from "@/modules/relatorios/resumo";
import { monthRange } from "@/modules/relatorios/sla";
import { lancarEntrada } from "@/modules/estoque/service";
import { enviadosParaConfirmar, filaExpedicao } from "@/modules/solicitacoes/queries";
import { aprovar, cancelarItem, criar, enviarLote, iniciarSeparacao, receber, separar, voltarEtapa } from "@/modules/solicitacoes/service";
import { lerFotoPlaqueta, salvarFotoPlaqueta } from "./fotos";
import { getAtivo, listarAtivos } from "./queries";
import { CAMPOS_FEISHU } from "./rules";
import type { ImportarAtivosInput } from "./schemas";
import { apagarAtivo, cadastrarAtivo, editarAtivo, descartarPendencia, importarAtivos } from "./service";

const tag = `AT${Date.now().toString(36).toUpperCase()}`;
const NOTEBOOK = "tipo_notebook";
const PDA = "tipo_pda";
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

let regionalId: string;
let outraRegional: string;
let almox: string;
let base: string;
let franquia: string;
let produto: string;
let pedinteId: string;
let equipeId: string;

const actor = (over: Partial<CurrentUser>): CurrentUser => ({
  id: equipeId,
  name: "Equipe Teste",
  login: "equipe",
  email: null,
  mustChangePassword: false,
  profile: { id: "", key: "teste", name: "Teste" },
  permissions: ["*"],
  scope: "GLOBAL",
  bases: [],
  baseIds: [],
  regionalIds: [],
  ...over,
});
const pedinte = () => actor({ id: pedinteId, name: "João Pedinte", scope: "BASE", baseIds: [base], permissions: ["solicitacoes.criar", "solicitacoes.ver"] });
const gestor = () => actor({ permissions: ["solicitacoes.ver", "solicitacoes.aprovar"] });
const almoxPerfil = () =>
  actor({ scope: "REGIONAL", regionalIds: [regionalId], permissions: ["solicitacoes.ver", "expedicao.separar", "expedicao.enviar", "estoque.ver", "ativos.ver", "ativos.operar"] });
const admin = () => actor({ permissions: ["solicitacoes.ver", "solicitacoes.liberar"] });

const ativo = (id: string) => db.ativo.findUniqueOrThrow({ where: { id } });
const linhas = (solicitacaoId: string) => db.solicitacaoAtivo.findMany({ where: { solicitacaoId }, orderBy: { id: "asc" } });
const status = async (id: string) => (await db.solicitacao.findUniqueOrThrow({ where: { id } })).status;
const historico = async (ativoId: string) => (await db.ativoMovimentacao.findMany({ where: { ativoId }, orderBy: { createdAt: "asc" } })).map((m) => m.tipo);
const syncs = (ativoId: string) => db.feishuSyncAtivo.findMany({ where: { ativoId }, orderBy: { createdAt: "asc" } });

let seq = 0;
const novaPlaqueta = () => `HQ${String(Date.now() % 1_000_000).padStart(6, "0")}${String(++seq).padStart(3, "0")}`;
const foto = async (user = almoxPerfil(), tipo: "PLAQUETA" | "ATIVO" | null = null) => (await salvarFotoPlaqueta(user, new File([JPG], "plaqueta.jpg", { type: "image/jpeg" }), tipo)).id;
const cadastrar = async (over: { tipoId?: string; plaqueta?: string; baseId?: string; estado?: AtivoEstado; pendenciaId?: string; fotoPlaqueta?: string | null; fotoAtivo?: string | null } = {}) =>
  cadastrarAtivo(almoxPerfil(), {
    plaqueta: novaPlaqueta(), tipoId: NOTEBOOK, baseId: almox, estado: "BOM",
    local: null, marca: null, modelo: null, serie: null, imei: null, notaFiscal: null, observacao: null, pendenciaId: null,
    fotoPlaqueta: "fotoPlaqueta" in over ? null : await foto(almoxPerfil(), "PLAQUETA"), fotoAtivo: "fotoAtivo" in over ? null : await foto(almoxPerfil(), "ATIVO"), ...over,
  });

beforeAll(async () => {
  regionalId = (await db.regional.create({ data: { code: `${tag}R`, name: "Regional teste" } })).id;
  outraRegional = (await db.regional.create({ data: { code: `${tag}X`, name: "Outra regional" } })).id;
  produto = (await db.produto.create({ data: { code: `${tag}-P`, name: "Insumo" } })).id;
  const perfil = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Teste", scope: "GLOBAL", permissions: [] } });
  pedinteId = (await db.user.create({ data: { name: "João Pedinte", login: `${tag.toLowerCase()}p`, profileId: perfil.id, feishuOpenId: `ou_${tag}` } })).id;
  equipeId = (await db.user.create({ data: { name: "Equipe Teste", login: `${tag.toLowerCase()}e`, profileId: perfil.id } })).id;
});

// Base e almoxarifado novos a cada teste: a base só tem um pedido aberto por vez (S16).
let n = 0;
beforeEach(async () => {
  n += 1;
  almox = (await db.base.create({ data: { code: `${tag}-ALM${n}`, name: "Almox", type: "ALMOXARIFADO", regionalId, centroCusto: `ALM ${n} SP - 100` } })).id;
  base = (await db.base.create({ data: { code: `${tag}-B${n}`, name: "Base", regionalId, centroCusto: `BASE ${n} SP - 200` } })).id;
  franquia = (await db.base.create({ data: { code: `${tag}-F${n}`, name: "Franquia", type: "FRANQUIA", regionalId } })).id;
  await lancarEntrada(actor({}), { baseId: almox, document: "NF", reason: null, itens: [{ produtoId: produto, quantity: 100, unitCost: 4 }] });
});

afterAll(async () => {
  const baseIds = (await db.base.findMany({ where: { code: { startsWith: tag } }, select: { id: true } })).map((b) => b.id);
  const sols = (await db.solicitacao.findMany({ where: { baseId: { in: baseIds } }, select: { id: true } })).map((s) => s.id);
  const ativos = (await db.ativo.findMany({ where: { baseId: { in: baseIds } }, select: { id: true } })).map((a) => a.id);
  await db.notification.deleteMany({ where: { refId: { in: sols } } });
  await db.solicitacao.deleteMany({ where: { id: { in: sols } } });
  await db.feishuSyncAtivo.deleteMany({ where: { ativoId: { in: ativos } } });
  await db.ativoMovimentacao.deleteMany({ where: { ativoId: { in: ativos } } });
  await db.ativoFoto.deleteMany({ where: { createdById: { in: [equipeId, pedinteId] } } });
  await db.ativoPendencia.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.ativo.deleteMany({ where: { id: { in: ativos } } });
  await db.shipmentPhoto.deleteMany({ where: { solicitacoes: { none: {} } } });
  await db.stockMovement.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockReservation.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockBalance.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: [equipeId, pedinteId] } } });
  await db.user.deleteMany({ where: { id: { in: [equipeId, pedinteId] } } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.produto.deleteMany({ where: { id: produto } });
  await db.base.deleteMany({ where: { id: { in: baseIds } } });
  await db.regional.deleteMany({ where: { id: { in: [regionalId, outraRegional] } } });
  await db.$disconnect();
});

type Pedido = { insumo?: number; ativos?: { tipoId: string; quantity: number }[] };
async function pedir({ insumo = 0, ativos = [{ tipoId: NOTEBOOK, quantity: 1 }] }: Pedido = {}) {
  const s = await criar(pedinte(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: insumo ? [{ produtoId: produto, quantity: insumo }] : [], ativos });
  return s.id;
}
async function ateSeparacao(p?: Pedido) {
  const id = await pedir(p);
  await aprovar(gestor(), { id, almoxarifadoId: almox, quantidades: {}, note: null });
  await iniciarSeparacao(almoxPerfil(), id);
  return id;
}
async function separarCom(id: string, plaquetas: string[], confirmaTipo = false) {
  const ls = (await linhas(id)).filter((l) => !l.cancelledAt);
  const ativos = [];
  for (const [i, l] of ls.entries()) ativos.push({ linhaId: l.id, plaqueta: plaquetas[i], fotoId: await foto(), confirmaTipo });
  return separar(almoxPerfil(), { id, quantidades: {}, ativos });
}
async function enviar(id: string) {
  const r = await enviarLote(almoxPerfil(), { ids: [id], tripId: "VIAGEM-A", volumes: 1, shippingNotes: null }, { mime: "image/jpeg", data: JPG });
  expect(r.failed).toEqual([]);
}

describe("ativo no pedido de insumos", () => {
  it("passo a passo: pedir insumo + notebook, aprovar, separar, enviar, receber", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao({ insumo: 20 });
    await separarCom(id, [a.plaqueta]);

    // Separado: reservado, mas ainda na base de origem e sem dono.
    expect(await status(id)).toBe("SEPARADA");
    expect(await ativo(a.id)).toMatchObject({ status: "RESERVADO", baseId: almox, responsavelId: null });
    expect(await syncs(a.id)).toHaveLength(0); // "reservado" não existe na matriz

    const [pronto] = (await filaExpedicao(almoxPerfil())).ready.filter((o) => o.id === id);
    expect(pronto._count).toEqual({ itens: 1, ativos: 1 });

    // Enviado: na hora, já é da base e de quem pediu.
    await enviar(id);
    // "Seu pedido chegou?" mostra o ativo que a pessoa está recebendo no nome dela.
    const [aConfirmar] = (await enviadosParaConfirmar(pedinte())).filter((p) => p.id === id);
    expect(aConfirmar.ativos).toEqual([{ tipo: { nome: "NOTEBOOK" }, ativo: { plaqueta: a.plaqueta } }]);
    expect(await ativo(a.id)).toMatchObject({ status: "EM_TRANSITO", baseId: base, responsavelId: pedinteId });
    const [sync] = await syncs(a.id);
    expect(sync).toMatchObject({ status: "SIMULACAO", pendencias: [] });
    expect(sync.campos).toEqual({
      [CAMPOS_FEISHU.centroCusto]: { de: `ALM ${n} SP - 100`, para: `BASE ${n} SP - 200` },
      [CAMPOS_FEISHU.status]: { de: "ESTOQUE", para: "EM OPERAÇÃO" },
      [CAMPOS_FEISHU.usuario]: { de: "", para: "João Pedinte" },
    });
    // O insumo do mesmo pedido baixou do estoque normalmente.
    expect(await db.stockBalance.findUniqueOrThrow({ where: { baseId_produtoId: { baseId: almox, produtoId: produto } } })).toMatchObject({ quantity: 80, reserved: 0 });

    await receber(pedinte(), id, null);
    expect(await status(id)).toBe("RECEBIDA");
    expect(await ativo(a.id)).toMatchObject({ status: "EM_OPERACAO", baseId: base, responsavelId: pedinteId });
    expect(await syncs(a.id)).toHaveLength(1); // para a matriz nada mudou no recebimento
    expect(await historico(a.id)).toEqual(["CADASTRO", "SEPARACAO", "ENVIO", "RECEBIMENTO"]);
  });

  it("pedido só com ativo (sem insumo) vai até o recebimento", async () => {
    const [a, b] = [await cadastrar(), await cadastrar()];
    const id = await ateSeparacao({ ativos: [{ tipoId: NOTEBOOK, quantity: 2 }] });
    expect(await linhas(id)).toHaveLength(2); // uma linha por peça
    await separarCom(id, [a.plaqueta, b.plaqueta]);
    await enviar(id);
    await receber(pedinte(), id, null);
    for (const x of [a, b]) expect(await ativo(x.id)).toMatchObject({ status: "EM_OPERACAO", baseId: base });
  });

  it("franquia não pede ativo", async () => {
    const user = actor({ id: pedinteId, scope: "BASE", baseIds: [franquia], permissions: ["solicitacoes.criar", "solicitacoes.ver"] });
    await expect(criar(user, { baseId: franquia, priority: "NORMAL", notes: null, peopleCount: 1, itens: [], ativos: [{ tipoId: NOTEBOOK, quantity: 1 }] })).rejects.toThrow();
  });

  it("cancelar o ativo na aprovação: a separação não pede a plaqueta dele", async () => {
    const id = await pedir({ insumo: 5 });
    const [l] = await linhas(id);
    await cancelarItem(gestor(), { id, ativo: l.id, reason: "Sem notebook agora" });
    await expect(cancelarItem(gestor(), { id, ativo: l.id, reason: "De novo" })).rejects.toThrow(/já foi cancelado/);
    await expect(cancelarItem(gestor(), { id, produtoId: produto, reason: "O último" })).rejects.toThrow();
    await aprovar(gestor(), { id, almoxarifadoId: almox, quantidades: {}, note: null });
    await separar(almoxPerfil(), { id, quantidades: {} });
    expect(await status(id)).toBe("SEPARADA");
  });
});

describe("separação", () => {
  it("sem plaqueta ou sem foto não conclui, e nada muda", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao({ insumo: 5 });
    const [l] = await linhas(id);
    await expect(separar(almoxPerfil(), { id, quantidades: {} })).rejects.toThrow(/plaqueta/);
    await expect(separar(almoxPerfil(), { id, quantidades: {}, ativos: [{ linhaId: l.id, plaqueta: a.plaqueta, fotoId: "nao-existe", confirmaTipo: false }] })).rejects.toThrow(/foto/);
    // Foto tirada por outra pessoa não vale.
    const alheia = await foto(actor({ id: pedinteId }));
    await expect(separar(almoxPerfil(), { id, quantidades: {}, ativos: [{ linhaId: l.id, plaqueta: a.plaqueta, fotoId: alheia, confirmaTipo: false }] })).rejects.toThrow(/foto/);
    expect(await status(id)).toBe("EM_SEPARACAO");
    expect(await ativo(a.id)).toMatchObject({ status: "ESTOQUE" });
    expect(await historico(a.id)).toEqual(["CADASTRO"]);
  });

  it("recusa plaqueta que não existe, baixa, sucata e manutenção", async () => {
    const id = await ateSeparacao();
    await expect(separarCom(id, ["HQ99999999"])).rejects.toThrow(/não está cadastrada/);
    const baixa = await cadastrar();
    await db.ativo.update({ where: { id: baixa.id }, data: { status: "BAIXA" satisfies AtivoStatus } });
    await expect(separarCom(id, [baixa.plaqueta])).rejects.toThrow(/baixa/);
    await expect(separarCom(id, [(await cadastrar({ estado: "SUCATA" })).plaqueta])).rejects.toThrow(/sucata/);
    await expect(separarCom(id, [(await cadastrar({ estado: "EM_MANUTENCAO" })).plaqueta])).rejects.toThrow(/manutenção/);
    expect(await status(id)).toBe("EM_SEPARACAO");
  });

  it("a mesma plaqueta não atende duas peças: desfaz tudo", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao({ ativos: [{ tipoId: NOTEBOOK, quantity: 2 }] });
    await expect(separarCom(id, [a.plaqueta, a.plaqueta])).rejects.toThrow(/já está separado/);
    expect(await ativo(a.id)).toMatchObject({ status: "ESTOQUE" });
    expect((await linhas(id)).every((l) => l.ativoId === null)).toBe(true);
  });

  it("descrição diferente da pedida só vai com confirmação", async () => {
    const pda = await cadastrar({ tipoId: PDA });
    const id = await ateSeparacao();
    await expect(separarCom(id, [pda.plaqueta])).rejects.toThrow(/é de PDA, mas o pedido é de NOTEBOOK/);
    await separarCom(id, [pda.plaqueta], true);
    expect(await ativo(pda.id)).toMatchObject({ status: "RESERVADO" });
    const mov = await db.ativoMovimentacao.findFirstOrThrow({ where: { ativoId: pda.id, tipo: "SEPARACAO" } });
    expect(mov.nota).toMatch(/Pedido era de NOTEBOOK/);
  });

  it("dois pedidos ao mesmo tempo com o mesmo ativo: só um consegue", async () => {
    const a = await cadastrar();
    const id1 = await ateSeparacao();
    // Segunda base, atendida pelo mesmo almoxarifado.
    const base2 = (await db.base.create({ data: { code: `${tag}-C${n}`, name: "Base 2", regionalId } })).id;
    const s2 = await criar(actor({ id: pedinteId, scope: "BASE", baseIds: [base2], permissions: ["solicitacoes.criar", "solicitacoes.ver"] }), {
      baseId: base2, priority: "NORMAL", peopleCount: 5, notes: null, itens: [], ativos: [{ tipoId: NOTEBOOK, quantity: 1 }],
    });
    await aprovar(gestor(), { id: s2.id, almoxarifadoId: almox, quantidades: {}, note: null });
    const r = await Promise.allSettled([separarCom(id1, [a.plaqueta]), separarCom(s2.id, [a.plaqueta])]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.solicitacaoAtivo.count({ where: { ativoId: a.id } })).toBe(1);
    expect((await historico(a.id)).filter((t) => t === "SEPARACAO")).toHaveLength(1);
  });
});

describe("voltar etapa", () => {
  async function ateRecebida() {
    const a = await cadastrar();
    const id = await ateSeparacao({ insumo: 10 });
    await separarCom(id, [a.plaqueta]);
    await enviar(id);
    await receber(pedinte(), id, null);
    return { a, id };
  }

  it("recebida → enviada → separada → em separação: o ativo volta ao ponto de cada etapa", async () => {
    const { a, id } = await ateRecebida();
    await voltarEtapa(admin(), { id, para: "ENVIADA", note: null });
    expect(await ativo(a.id)).toMatchObject({ status: "EM_TRANSITO", baseId: base, responsavelId: pedinteId });
    await voltarEtapa(admin(), { id, para: "SEPARADA", note: null });
    expect(await ativo(a.id)).toMatchObject({ status: "RESERVADO", baseId: almox, responsavelId: null });
    await voltarEtapa(admin(), { id, para: "EM_SEPARACAO", note: null });
    expect(await ativo(a.id)).toMatchObject({ status: "ESTOQUE", baseId: almox, responsavelId: null });
    expect((await linhas(id))[0].ativoId).toBeNull();
    // Livre de novo: dá para separar o mesmo ativo.
    await separarCom(id, [a.plaqueta]);
    expect(await ativo(a.id)).toMatchObject({ status: "RESERVADO" });
  });

  it("recebida direto para aguardando aprovação: desfaz tudo e avisa a matriz (simulação) da volta", async () => {
    const { a, id } = await ateRecebida();
    await voltarEtapa(admin(), { id, para: "PENDENTE", note: "pedido errado" });
    expect(await ativo(a.id)).toMatchObject({ status: "ESTOQUE", baseId: almox, responsavelId: null });
    const s = await syncs(a.id);
    expect(s).toHaveLength(2);
    expect(s[1].campos).toMatchObject({ [CAMPOS_FEISHU.status]: { de: "EM OPERAÇÃO", para: "ESTOQUE" }, [CAMPOS_FEISHU.usuario]: { de: "João Pedinte", para: "" } });
    expect(await db.stockBalance.findUniqueOrThrow({ where: { baseId_produtoId: { baseId: almox, produtoId: produto } } })).toMatchObject({ quantity: 100, reserved: 0 });
  });

  it("devolve ao dono e ao status de antes um ativo que já estava em uso", async () => {
    const a = await cadastrar();
    await db.ativo.update({ where: { id: a.id }, data: { status: "EM_OPERACAO", responsavelId: equipeId } });
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    await enviar(id);
    await voltarEtapa(admin(), { id, para: "APROVADA", note: null });
    expect(await ativo(a.id)).toMatchObject({ status: "EM_OPERACAO", baseId: almox, responsavelId: equipeId });
  });

  it("não volta se o ativo já foi movimentado depois, e o pedido fica como estava", async () => {
    const { a, id } = await ateRecebida();
    await db.ativo.update({ where: { id: a.id }, data: { baseId: almox } });
    await expect(voltarEtapa(admin(), { id, para: "SEPARADA", note: null })).rejects.toThrow(/já foi movimentado/);
    expect(await status(id)).toBe("RECEBIDA");
  });
});

describe("cadastro, alcance e fotos", () => {
  it("plaqueta repetida e base fora do alcance são recusadas", async () => {
    const a = await cadastrar();
    await expect(cadastrar({ plaqueta: a.plaqueta })).rejects.toThrow(/já está cadastrada/);
    const longe = await db.base.create({ data: { code: `${tag}-L${n}`, name: "Longe", regionalId: outraRegional } });
    await expect(cadastrar({ baseId: longe.id })).rejects.toThrow(/Base não encontrada/);
    await expect(cadastrarAtivo(pedinte(), { plaqueta: novaPlaqueta(), tipoId: NOTEBOOK, baseId: base, estado: "BOM", local: null, marca: null, modelo: null, serie: null, imei: null, notaFiscal: null, observacao: null, pendenciaId: null, fotoPlaqueta: null, fotoAtivo: null })).rejects.toThrow(/permissão/);
  });

  it("cada um só vê os ativos do próprio alcance", async () => {
    const a = await cadastrar();
    const deFora = actor({ scope: "REGIONAL", regionalIds: [outraRegional], permissions: ["ativos.ver"] });
    expect((await listarAtivos(almoxPerfil(), { q: a.plaqueta, page: 1 })).total).toBe(1);
    expect((await listarAtivos(deFora, { q: a.plaqueta, page: 1 })).total).toBe(0);
    expect(await getAtivo(deFora, a.id)).toBeNull();
  });

  it("a foto da plaqueta é vista por quem vê o pedido ou o ativo, e por mais ninguém", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    const f = await db.ativoFoto.findFirstOrThrow({ where: { ativoId: a.id, tipo: null } }); // a da separação
    expect(f.solicitacaoId).toBe(id);
    expect(await lerFotoPlaqueta(pedinte(), f.id)).not.toBeNull(); // quem pediu
    expect(await lerFotoPlaqueta(actor({ id: "outro", scope: "BASE", baseIds: [franquia], permissions: ["solicitacoes.ver", "ativos.ver"] }), f.id)).toBeNull();
  });
});

describe("importação da planilha de inventário", () => {
  type Item = ImportarAtivosInput["itens"][number];
  type Pend = NonNullable<ImportarAtivosInput["pendencias"]>[number];
  const item = (over: Partial<Item> = {}): Item => ({ plaqueta: novaPlaqueta(), tipoId: NOTEBOOK, mudarBase: false, serie: null, local: null, estado: null, observacao: null, fotoIds: [], ...over });
  const pend = (over: Partial<Pend> = {}): Pend => ({ nome: "MESA", tipoId: null, motivo: "SEM_PLAQUETA", lida: null, linha: 5, serie: null, local: null, estado: null, observacao: null, fotoIds: [], ...over });
  const importar = (itens: Item[], over: Partial<ImportarAtivosInput> = {}, user = almoxPerfil()) => importarAtivos(user, { baseId: base, arquivo: "BASE.xlsx", itens, pendencias: null, ...over });

  it("novo entra em operação na base, com a foto; de novo não muda nem duplica", async () => {
    const i = item({ local: "Sala", fotoIds: [await foto()] });
    const [r] = await importar([i]);
    expect(r.resultado).toBe("novo");
    expect(await ativo(r.id!)).toMatchObject({ baseId: base, status: "EM_OPERACAO", local: "Sala", estado: "BOM" });
    expect(await db.ativoFoto.count({ where: { ativoId: r.id } })).toBe(1);
    expect((await importar([i]))[0].resultado).toBe("igual");
    expect(await historico(r.id!)).toEqual(["CADASTRO"]);
    const [noAlmox] = await importar([item()], { baseId: almox });
    expect((await ativo(noAlmox.id!)).status).toBe("ESTOQUE");
  });

  it("atualiza só o que veio preenchido, sem trocar o tipo", async () => {
    const a = await cadastrar({ estado: "NOVO" });
    const [r] = await importar([item({ plaqueta: a.plaqueta, tipoId: PDA, serie: "S1" })], { baseId: almox });
    expect(r.resultado).toBe("atualizado");
    expect(await ativo(a.id)).toMatchObject({ serie: "S1", estado: "NOVO", tipoId: NOTEBOOK });
    expect(await historico(a.id)).toEqual(["CADASTRO", "INVENTARIO"]);
  });

  it("ativo de outra base só muda com confirmação, e um erro não derruba os outros", async () => {
    const a = await cadastrar();
    const r = await importar([item({ plaqueta: a.plaqueta }), item()]);
    expect(r.map((x) => x.resultado)).toEqual(["erro", "novo"]);
    expect((await ativo(a.id)).baseId).toBe(almox);
    expect((await importar([item({ plaqueta: a.plaqueta, mudarBase: true })]))[0].resultado).toBe("mudou");
    expect(await ativo(a.id)).toMatchObject({ baseId: base, status: "EM_OPERACAO", responsavelId: null });
    expect(await syncs(a.id)).toHaveLength(1);
  });

  it("não puxa ativo reservado num pedido nem de base fora do alcance", async () => {
    const a = await cadastrar();
    await separarCom(await ateSeparacao(), [a.plaqueta]);
    expect((await importar([item({ plaqueta: a.plaqueta, mudarBase: true })]))[0].erro).toMatch(/pedido ou em baixa/);
    const longe = await db.base.create({ data: { code: `${tag}-L${n}`, name: "Longe", regionalId: outraRegional } });
    const b = await cadastrar();
    await db.ativo.update({ where: { id: b.id }, data: { baseId: longe.id } });
    expect((await importar([item({ plaqueta: b.plaqueta, mudarBase: true })]))[0].erro).toMatch(/fora do seu alcance/);
  });

  it("recusa franquia, base de outra regional e quem não opera ativos", async () => {
    const longe = await db.base.create({ data: { code: `${tag}-L${n}`, name: "Longe", regionalId: outraRegional } });
    await expect(importar([item()], { baseId: franquia })).rejects.toThrow(/Base não encontrada/);
    await expect(importar([item()], { baseId: longe.id })).rejects.toThrow(/Base não encontrada/);
    await expect(importar([item()], {}, pedinte())).rejects.toThrow(/permissão/);
  });

  it("pendências: refaz a lista do mesmo arquivo, cadastra levando a foto e descarta", async () => {
    const f = await foto();
    await importar([], { pendencias: [pend({ fotoIds: [f] }), pend({ linha: 6 })] });
    await importar([], { arquivo: "OUTRA.xlsx", pendencias: [pend({ nome: "CADEIRA" })] });
    await importar([], { pendencias: [pend({ fotoIds: [await foto()] })] });
    const lista = await db.ativoPendencia.findMany({ where: { baseId: base }, orderBy: { nome: "asc" }, include: { fotos: true } });
    expect(lista.map((p) => p.nome)).toEqual(["CADEIRA", "MESA"]);
    expect(await db.ativoFoto.findUnique({ where: { id: f } })).toBeNull(); // a foto da lista antiga foi junto

    const [cadeira, mesa] = lista;
    expect(await lerFotoPlaqueta(almoxPerfil(), mesa.fotos[0].id)).not.toBeNull();
    expect(await lerFotoPlaqueta(pedinte(), mesa.fotos[0].id)).toBeNull();
    const a = await cadastrar({ baseId: base, pendenciaId: mesa.id });
    expect((await ativo(a.id)).status).toBe("EM_OPERACAO");
    expect((await db.ativoFoto.findUniqueOrThrow({ where: { id: mesa.fotos[0].id } })).ativoId).toBe(a.id);
    await expect(descartarPendencia(pedinte(), cadeira.id)).rejects.toThrow(/permissão/);
    await descartarPendencia(almoxPerfil(), cadeira.id);
    expect(await db.ativoPendencia.count({ where: { baseId: base } })).toBe(0);
  });
});

describe("ativos no resumo mensal", () => {
  const { key, end } = monthRange(undefined, new Date());
  const doisMeses = new Date(end.getTime() + 5 * 86_400_000); // já no mês seguinte
  const ver = (now?: Date, user = actor({})) => resumoMensal(user, { mes: key, regionalId, now }).then((r) => r.ativos);
  const naBase = async (id: string, now?: Date) => {
    const code = (await db.base.findUniqueOrThrow({ where: { id } })).code;
    const r = await ver(now);
    return { total: r?.linhas.find((l) => l.base === code)?.total ?? 0, recebidos: r?.destinos.find((x) => x.base === code) };
  };

  it("o envio aparece com destino, tipo e origem; desfeito, some", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    expect(await naBase(almox)).toMatchObject({ total: 1 });
    await enviar(id);
    expect(await naBase(almox)).toMatchObject({ total: 0 });
    expect(await naBase(base)).toEqual({ total: 1, recebidos: { base: `${tag}-B${n}`, n: 1, tipos: [{ nome: "NOTEBOOK", n: 1 }], origens: [`${tag}-ALM${n}`] } });
    await voltarEtapa(admin(), { id, para: "SEPARADA", note: "teste" });
    expect(await naBase(base)).toEqual({ total: 0, recebidos: undefined });
  });

  it("mês fechado mostra onde o ativo estava no fim dele, não onde está agora", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    await enviar(id);
    // Finge que o envio foi no mês seguinte.
    await db.ativoMovimentacao.updateMany({ where: { ativoId: a.id, tipo: "ENVIO" }, data: { createdAt: new Date(end.getTime() + 86_400_000) } });
    await db.solicitacao.update({ where: { id }, data: { shippedAt: new Date(end.getTime() + 86_400_000) } });
    expect(await naBase(almox, doisMeses)).toMatchObject({ total: 1 });
    expect(await naBase(base, doisMeses)).toEqual({ total: 0, recebidos: undefined });
  });

  it("quem não pode ver ativos não recebe os números deles", async () => {
    await cadastrar();
    expect(await ver(undefined, actor({ permissions: ["relatorios.ver"] }))).toBeNull();
  });
});

describe("fotos no armazenamento de arquivos", () => {
  // Um Supabase Storage de mentira, na memória: estes testes nunca falam com o de verdade.
  const arquivos = new Map<string, Uint8Array>();
  beforeEach(() => {
    arquivos.clear();
    vi.stubEnv("SUPABASE_URL", "https://armazenamento.test");
    vi.stubEnv("SUPABASE_SECRET_KEY", "chave-de-teste");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const caminho = new URL(url).pathname.replace(/^.*portal-ativos\/?/, "");
      if (init.method === "POST") arquivos.set(caminho, init.body as Uint8Array);
      else if (init.method === "DELETE") for (const p of JSON.parse(init.body as string).prefixes) arquivos.delete(p);
      else return arquivos.has(caminho) ? new Response(arquivos.get(caminho) as Uint8Array<ArrayBuffer>) : new Response('{"message":"Object not found"}', { status: 400 });
      return new Response("{}");
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const linhaPend = (fotoIds: string[]) => ({ nome: "MESA", tipoId: null, motivo: "SEM_PLAQUETA" as const, lida: null, linha: 5, serie: null, local: null, estado: null, observacao: null, fotoIds });
  const importar = (fotoIds: string[]) => importarAtivos(almoxPerfil(), { baseId: base, arquivo: "BASE.xlsx", itens: [], pendencias: [linhaPend(fotoIds)] });

  it("o banco guarda só o endereço, e quem não pode ver continua sem ver", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    const f = await db.ativoFoto.findFirstOrThrow({ where: { ativoId: a.id, tipo: null } }); // a da separação
    expect(f.data).toBeNull();
    expect([...arquivos.keys()]).toContain(f.caminho);
    expect(await lerFotoPlaqueta(pedinte(), f.id)).toEqual({ mime: "image/jpeg", bytes: JPG });
    expect(await lerFotoPlaqueta(actor({ id: "outro", scope: "BASE", baseIds: [franquia], permissions: ["solicitacoes.ver", "ativos.ver"] }), f.id)).toBeNull();
  });

  it("refazer ou descartar a pendência apaga o arquivo; cadastrar o ativo mantém", async () => {
    await importar([await foto()]);
    await importar([await foto()]);
    expect(arquivos.size).toBe(1);
    const p = await db.ativoPendencia.findFirstOrThrow({ where: { baseId: base } });
    await cadastrar({ baseId: base, pendenciaId: p.id, fotoPlaqueta: null, fotoAtivo: null }); // item da planilha: as fotos dele bastam
    expect(arquivos.size).toBe(1);
    await importar([await foto()]);
    expect(arquivos.size).toBe(2);
    await descartarPendencia(almoxPerfil(), (await db.ativoPendencia.findFirstOrThrow({ where: { baseId: base } })).id);
    expect(arquivos.size).toBe(1);
  });

  it("foto que ninguém usou em 1 dia some do banco e do armazenamento", async () => {
    const velha = await foto();
    await db.ativoFoto.update({ where: { id: velha }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    await foto();
    expect(await db.ativoFoto.findUnique({ where: { id: velha } })).toBeNull();
    expect(arquivos.size).toBe(1);
  });

  it("na produção, sem armazenamento configurado, recusa em vez de encher o banco", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(foto()).rejects.toThrow(/não está configurado/);
  });
});

describe("apagar ativo cadastrado por engano", () => {
  const quem = (permissions: string[], over: Partial<CurrentUser> = {}) => actor({ scope: "REGIONAL", regionalIds: [regionalId], permissions: permissions as CurrentUser["permissions"], ...over });

  it("apaga o ativo, as fotos e o histórico, e anota na auditoria", async () => {
    const a = await cadastrar();
    const f = await foto();
    await db.ativoFoto.update({ where: { id: f }, data: { ativoId: a.id } });
    expect(await apagarAtivo(quem(["ativos.excluir"]), a.id)).toBe(a.plaqueta);
    expect(await db.ativo.findUnique({ where: { id: a.id } })).toBeNull();
    expect(await db.ativoFoto.findUnique({ where: { id: f } })).toBeNull();
    expect(await db.ativoMovimentacao.count({ where: { ativoId: a.id } })).toBe(0);
    expect(await db.auditLog.findFirst({ where: { action: "ativo.apagar", entityId: a.id } })).not.toBeNull();
    // A plaqueta fica livre para o cadastro certo.
    await cadastrar({ plaqueta: a.plaqueta });
  });

  it("quem só cadastra não apaga; de fora da regional, nem encontra", async () => {
    const a = await cadastrar();
    await expect(apagarAtivo(almoxPerfil(), a.id)).rejects.toThrow(/permissão/);
    await expect(apagarAtivo(quem(["ativos.excluir"], { regionalIds: [outraRegional] }), a.id)).rejects.toThrow(/não encontrado/);
    expect(await db.ativo.findUnique({ where: { id: a.id } })).not.toBeNull();
  });

  it("ativo que passou por pedido não é apagado, nem depois de voltar etapa", async () => {
    const a = await cadastrar();
    const id = await ateSeparacao();
    await separarCom(id, [a.plaqueta]);
    await expect(apagarAtivo(quem(["ativos.excluir"]), a.id)).rejects.toThrow(/já passou por um pedido/);
    await voltarEtapa(admin(), { id, para: "EM_SEPARACAO", note: null });
    await expect(apagarAtivo(quem(["ativos.excluir"]), a.id)).rejects.toThrow(/já passou por um pedido/);
  });
});

describe("A10: fotos no cadastro", () => {
  it("sem a foto da plaqueta ou do ativo não cadastra; com as duas, ficam na ficha com o nome", async () => {
    await expect(cadastrar({ fotoPlaqueta: null })).rejects.toThrow("Tire a foto da plaqueta.");
    await expect(cadastrar({ fotoAtivo: null })).rejects.toThrow("Tire a foto do ativo.");
    const a = await cadastrar();
    const fotos = await db.ativoFoto.findMany({ where: { ativoId: a.id }, orderBy: { tipo: "asc" } });
    expect(fotos.map((f) => f.tipo)).toEqual(["ATIVO", "PLAQUETA"]);
  });
  it("foto de outra pessoa ou já usada não entra", async () => {
    const usada = (await db.ativoFoto.findFirstOrThrow({ where: { ativoId: { not: null }, tipo: "PLAQUETA" } })).id;
    await expect(cadastrar({ fotoPlaqueta: usada } as never)).rejects.toThrow("Tire as fotos de novo.");
  });
});

describe("A10: fotos na edição", () => {
  it("foto nova entra na ficha; salvar de novo a mesma tela não dá erro", async () => {
    const a = await cadastrar();
    const nova = await foto(almoxPerfil(), "ATIVO");
    const dados = { id: a.id, estado: "BOM" as const, local: null, marca: null, modelo: null, serie: null, imei: null, notaFiscal: null, observacao: null, fotoPlaqueta: null, fotoAtivo: nova };
    await editarAtivo(almoxPerfil(), dados);
    await editarAtivo(almoxPerfil(), dados);
    expect(await db.ativoFoto.count({ where: { ativoId: a.id } })).toBe(3);
    await expect(editarAtivo(almoxPerfil(), { ...dados, fotoAtivo: "nao-existe" })).rejects.toThrow("Tire as fotos de novo.");
  });
});

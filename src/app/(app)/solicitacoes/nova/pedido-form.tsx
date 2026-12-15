"use client";

import { useKeepForm } from "@/components/use-keep-form";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox, SelectBox } from "@/components/ui/combobox";
import { normalize, type ComboOption } from "@/components/ui/combobox-rules";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/form-field";
import { useServerMessage, useT } from "@/i18n/client";
import type { FormState } from "@/lib/action-result";
import { MOTIVO_URGENTE_MIN } from "@/modules/solicitacoes/rules";
import { criarAction } from "../actions";

type Produto = { id: string; code: string; name: string; unit: string };
type Base = { id: string; code: string; name: string; regionalId: string; pedePessoas: boolean; /** S31: prazos para escolher e quando poderá pedir de novo. */ prazos?: { n: number; data: string }[]; cicloAte: string | null; emAndamento: string | null; jaFez?: "INSUMOS" | "LACRES" | null; foraDoDia?: boolean };
type Linha = { key: number; produtoId: string; livre: string; quantity: string };

const RASCUNHO = "pedido-rascunho";

/**
 * disponivel: por regional, quanto de cada produto há nos almoxarifados dela (S11). A lista só mostra o que
 * o almoxarifado da regional da base tem, e a quantidade não passa do disponível (o servidor confere de novo).
 */
export function PedidoForm({
  bases,
  produtos: todos,
  disponivel,
  almoxes,
  tiposAtivo = [],
  suporte,
}: {
  bases: Base[];
  produtos: Produto[];
  /** Ids dos produtos que têm saldo, por regional. Só isso: a quantidade em estoque não vai para a base nem para a franquia. */
  disponivel: Record<string, string[]>;
  /** Códigos dos almoxarifados ativos de cada regional (só para explicar quando não há nada). */
  almoxes: Record<string, string[]>;
  /** A1: ativos (notebook, PDA...) que podem ser pedidos junto. */
  tiposAtivo?: { id: string; nome: string }[];
  /** E31: nome da pessoa, quando é o suporte olhando. Nada grava nesse modo, então o envio fica travado e a tela diz por quê. */
  suporte?: string;
}) {
  const t = useT();
  const tm = useServerMessage();
  const { state, pending, formProps } = useKeepForm<FormState>(criarAction, {});
  const nextKey = useRef(1);
  const [baseId, setBaseId] = useState(bases.length === 1 ? bases[0].id : "");
  const [urgente, setUrgente] = useState(false);
  const base = bases.find((b) => b.id === baseId);
  const temSaldo = useMemo(() => new Set(base ? (disponivel[base.regionalId] ?? []) : []), [base, disponivel]);
  const produtos = useMemo(() => todos.filter((p) => temSaldo.has(p.id)), [todos, temSaldo]);
  const [linhas, setLinhas] = useState<Linha[]>([{ key: 0, produtoId: "", livre: "", quantity: "" }]);

  // Sugestões do campo "Insumos": busca por código ou nome, mostrando o saldo da regional da base.
  const opcoes = useMemo<ComboOption[]>(
    () => produtos.map((p) => ({ value: p.id, label: p.name, hint: p.code, description: p.unit })),
    [produtos],
  );
  const byId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);

  // Trocou de base: o saldo muda, então tira da lista o que não existe mais na nova regional.
  const trocarBase = (id: string) => {
    const novo = bases.find((b) => b.id === id);
    const dispNovo = new Set(novo ? (disponivel[novo.regionalId] ?? []) : []);
    setBaseId(id);
    setLinhas((ls) => ls.map((l) => (dispNovo.has(l.produtoId) ? l : { ...l, produtoId: "" })));
  };
  const update = (key: number, patch: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLinha = () => setLinhas((ls) => [...ls, { key: nextKey.current++, produtoId: "", livre: "", quantity: "" }]);
  // Linha com produto do cadastro vira item; linha só com texto digitado vira "fora do cadastro" (segue como texto).
  const itens = linhas.filter((l) => l.produtoId).map((l) => ({ produtoId: l.produtoId, quantity: Number(l.quantity) }));
  const outros = linhas.filter((l) => !l.produtoId && l.livre).map((l) => ({ nome: l.livre, quantity: Number(l.quantity) }));
  const [pecas, setPecas] = useState<{ key: number; tipoId: string; quantity: string }[]>([]);
  const ativos = pecas.filter((a) => a.tipoId).map((a) => ({ tipoId: a.tipoId, quantity: Number(a.quantity) }));
  const mudarPeca = (key: number, patch: { tipoId?: string; quantity?: string }) => setPecas((as) => as.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  // O sistema foi atualizado com a página aberta: guarda os itens, recarrega e devolve tudo para a lista.
  const atualizar = () => {
    try {
      sessionStorage.setItem(RASCUNHO, JSON.stringify({ baseId, linhas, pecas }));
    } catch {}
    window.location.reload();
  };
  useEffect(() => {
    try {
      const salvo = sessionStorage.getItem(RASCUNHO);
      if (!salvo) return;
      sessionStorage.removeItem(RASCUNHO);
      const r = JSON.parse(salvo) as { baseId: string; linhas: Linha[]; pecas: { key: number; tipoId: string; quantity: string }[] };
      if (!bases.some((b) => b.id === r.baseId)) return;
      nextKey.current = Math.max(0, ...r.linhas.map((l) => l.key), ...r.pecas.map((p) => p.key)) + 1;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage só existe no navegador, depois de montar
      setBaseId(r.baseId);
      setLinhas(r.linhas);
      setPecas(r.pecas);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir a página
  }, []);
  const soQtd = linhas.some((l) => !l.produtoId && !l.livre && l.quantity); // quantidade sem insumo
  const invalid =
    itens.length + outros.length + ativos.length === 0 || [...itens, ...outros, ...ativos].some((i) => !(i.quantity > 0)) || soQtd || !!base?.cicloAte || !!base?.emAndamento || !!base?.jaFez || !!base?.foraDoDia;

  return (
    <form {...formProps} className="space-y-4">
      <input type="hidden" name="itens" value={JSON.stringify(itens)} />
      <input type="hidden" name="outros" value={JSON.stringify(outros)} />
      <input type="hidden" name="ativos" value={JSON.stringify(ativos)} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("solicitacoes.nova.base")} htmlFor="baseId">
          {bases.length === 1 ? (
            <>
              <input type="hidden" name="baseId" value={bases[0].id} />
              <p id="baseId" className="pt-2 text-sm font-medium">
                {bases[0].code} · {bases[0].name}
              </p>
            </>
          ) : (
            <SelectBox id="baseId" name="baseId" required value={baseId} onValueChange={trocarBase}>
              <option value="" disabled>
                {t("solicitacoes.nova.escolhaBase")}
              </option>
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </SelectBox>
          )}
        </Field>
        {base?.pedePessoas && (
          <Field label={t("solicitacoes.nova.pessoas")} htmlFor="peopleCount" hint={t("solicitacoes.nova.pessoasAjuda")}>
            <Input id="peopleCount" name="peopleCount" type="number" min={1} max={99999} step={1} inputMode="numeric" required className="max-w-40" />
          </Field>
        )}
        {base?.prazos && (
          <Field label={t("solicitacoes.nova.prazo")} htmlFor="prazoSemanas" hint={t("solicitacoes.nova.prazoAjuda")}>
            <SelectBox key={base.id} id="prazoSemanas" name="prazoSemanas" defaultValue="" required>
              <option value="" disabled>
                {t("solicitacoes.nova.prazoEscolha")}
              </option>
              {base.prazos.map((p) => (
                <option key={p.n} value={String(p.n)}>
                  {t(p.n === 1 ? "solicitacoes.nova.prazo1" : "solicitacoes.nova.prazoN", { n: p.n, data: p.data })}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}
        <Field label={t("solicitacoes.nova.prioridade")} htmlFor="priority">
          <SelectBox id="priority" name="priority" defaultValue="NORMAL" onValueChange={(v) => setUrgente(v === "URGENTE")}>
            <option value="NORMAL">{t("solicitacoes.prioridade.NORMAL")}</option>
            <option value="URGENTE">{t("solicitacoes.prioridade.URGENTE")}</option>
          </SelectBox>
        </Field>
      </div>

      {base?.foraDoDia && (
        <Alert>
          <AlertDescription className="text-foreground">{t("solicitacoes.nova.foraDoDia")}</AlertDescription>
        </Alert>
      )}

      {base?.cicloAte && (
        <Alert>
          <AlertDescription className="text-foreground">{t(base.jaFez ? "solicitacoes.nova.noCicloFranquia" : "solicitacoes.nova.noCiclo", { data: base.cicloAte })}</AlertDescription>
        </Alert>
      )}

      {base?.jaFez && !base.cicloAte && (
        <Alert>
          <AlertDescription className="text-foreground">{t(base.jaFez === "LACRES" ? "solicitacoes.nova.jaFezLacres" : "solicitacoes.nova.jaFezInsumos")}</AlertDescription>
        </Alert>
      )}

      {base?.emAndamento && !base.jaFez && (
        <Alert>
          <AlertDescription className="text-foreground">{t("solicitacoes.nova.emAndamento", { n: base.emAndamento })}</AlertDescription>
        </Alert>
      )}

      {base && produtos.length === 0 && (
        <Alert>
          <AlertDescription className="text-foreground">
            {almoxes[base.regionalId]?.length
              ? t("solicitacoes.nova.semEstoqueRegional", { almox: almoxes[base.regionalId].join(", ") })
              : t("solicitacoes.nova.semAlmoxRegional")}
          </AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("solicitacoes.nova.insumos")}</p>
        {linhas.map((l, i) => {
          const p = byId.get(l.produtoId);
          // O que foi digitado existe no cadastro e tem saldo em outro almoxarifado, mas não no da regional desta base (S11).
          const q = normalize(l.livre.trim());
          const semSaldoAqui = !!base && !l.produtoId && q.length > 0 && todos.some((x) => !temSaldo.has(x.id) && normalize(`${x.code} ${x.name}`).includes(q));
          const textoLivre = t(semSaldoAqui ? "solicitacoes.nova.semSaldoRegional" : "solicitacoes.nova.foraCadastro");
          return (
            <div key={l.key} className="flex items-start gap-2">
              <div className="flex-1">
                <Combobox
                  options={opcoes}
                  value={l.produtoId}
                  onValueChange={(v) => update(l.key, { produtoId: v, ...(v && { livre: "" }) })}
                  freeText={l.livre}
                  onFreeTextChange={(txt) => update(l.key, { livre: txt })}
                  freeDescription={semSaldoAqui ? t("solicitacoes.nova.semSaldoRegional") : undefined}
                  placeholder={t("solicitacoes.nova.buscaPh")}
                  aria-label={t("solicitacoes.nova.produtoN", { n: i + 1 })}
                  emptyText={base ? t("solicitacoes.nova.semInsumos") : t("solicitacoes.nova.escolhaBaseInsumos")}
                />
                {!l.produtoId && l.livre && <p className="mt-1 text-xs text-muted-foreground">{textoLivre}</p>}
              </div>
              <Input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={l.quantity}
                placeholder={t("solicitacoes.nova.qtd")}
                aria-label={t("solicitacoes.nova.quantidadeN", { n: i + 1 })}
                onChange={(e) => update(l.key, { quantity: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && i === linhas.length - 1) {
                    e.preventDefault();
                    addLinha();
                  }
                }}
                className="w-28"
              />
              <span className="w-24 pt-1 text-xs text-muted-foreground">
                {p?.unit}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("solicitacoes.nova.remover")}
                disabled={linhas.length === 1}
                onClick={() => setLinhas((ls) => ls.filter((x) => x.key !== l.key))}
              >
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" onClick={addLinha}>
          <Plus /> {t("solicitacoes.nova.adicionar")}
        </Button>
      </div>

      {tiposAtivo.length > 0 && (
        <div className="space-y-2 rounded-lg border p-3">
          <div>
            <p className="text-sm font-medium">{t("ativos.pedido.titulo")}</p>
            <p className="text-xs text-muted-foreground">{t("ativos.pedido.ajuda")}</p>
          </div>
          {pecas.map((a) => (
            <div key={a.key} className="flex items-start gap-2">
              <div className="flex-1">
                <SelectBox value={a.tipoId} onValueChange={(v) => mudarPeca(a.key, { tipoId: v })} aria-label={t("ativos.pedido.qual")}>
                  <option value="" disabled>
                    {t("ativos.pedido.qual")}
                  </option>
                  {tiposAtivo
                    .filter((x) => x.id === a.tipoId || !pecas.some((o) => o.tipoId === x.id))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.nome}
                      </option>
                    ))}
                </SelectBox>
              </div>
              <Input type="number" min={1} max={20} step={1} inputMode="numeric" value={a.quantity} aria-label={t("solicitacoes.nova.qtd")} onChange={(e) => mudarPeca(a.key, { quantity: e.target.value })} className="w-28" />
              <Button type="button" variant="ghost" size="icon" aria-label={t("solicitacoes.nova.remover")} onClick={() => setPecas((as) => as.filter((x) => x.key !== a.key))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setPecas((as) => [...as, { key: nextKey.current++, tipoId: "", quantity: "1" }])}>
            <Plus /> {t("ativos.pedido.adicionar")}
          </Button>
        </div>
      )}

      {/* S30: urgente pede o motivo (obrigatório, mínimo de letras conferido também no servidor). */}
      <Field
        label={t(urgente ? "solicitacoes.nova.motivoUrgencia" : "solicitacoes.nova.observacao")}
        htmlFor="notes"
        hint={urgente ? t("solicitacoes.nova.motivoUrgenciaAjuda", { n: MOTIVO_URGENTE_MIN }) : undefined}
      >
        <Textarea id="notes" name="notes" maxLength={500} rows={urgente ? 3 : 2} required={urgente} minLength={urgente ? MOTIVO_URGENTE_MIN : undefined} className={urgente ? "border-destructive" : undefined} />
      </Field>

      {state.error && (
        <Alert variant="destructive">
          <AlertDescription>{tm(state.error)}</AlertDescription>
          {state.recarregar && (
            <Button type="button" variant="outline" className="mt-2 w-fit" onClick={atualizar}>
              {t("solicitacoes.nova.atualizarPagina")}
            </Button>
          )}
        </Alert>
      )}
      {suporte && (
        <Alert variant="destructive">
          <AlertDescription>{t("suporte.naoEnvia", { nome: suporte })}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" disabled={pending || invalid || !!suporte}>
        {pending ? t("solicitacoes.nova.enviando") : t("solicitacoes.nova.enviar")}
      </Button>
    </form>
  );
}

"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { AtivoCampos } from "@/components/ativo-campos";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { SelectBox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useServerMessage, useT } from "@/i18n/client";
import { cadastrarNaSeparacaoAction } from "../../ativos/actions";

/** Listas do cadastro; só vêm para quem pode cadastrar ativo. */
export type OpcoesCadastro = { tipos: { id: string; nome: string }[]; bases: { id: string; code: string; name: string }[]; baseId: string };

/**
 * A9: a plaqueta lida não existe: cadastra por cima do pedido. Fechar ou salvar volta para a separação como ela estava,
 * com as quantidades e as fotos.
 */
export function CadastrarAtivoNoPedido({ plaqueta, tipoId, opcoes, onCadastrado }: { plaqueta: string; tipoId: string; opcoes: OpcoesCadastro; onCadastrado: (baseId: string) => void }) {
  const t = useT();
  const tm = useServerMessage();
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Este formulário está dentro do da separação na árvore do React: sem isto, concluiria a separação junto.
    e.stopPropagation();
    const f = new FormData(e.currentTarget);
    setSalvando(true);
    setErro("");
    try {
      const r = await cadastrarNaSeparacaoAction(f);
      if (r.error) setErro(tm(r.error));
      else {
        setAberto(false);
        onCadastrado(String(f.get("baseId")));
      }
    } catch {
      setErro(tm("Erro inesperado. Tente novamente."));
    }
    setSalvando(false);
  }

  return (
    <Dialog open={aberto} onOpenChange={(o) => !salvando && setAberto(o)}>
      <DialogTrigger asChild>
        <Button type="button" className="h-11 w-full">
          <Plus /> {t("ativos.noPedido.botao")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("ativos.noPedido.titulo", { plaqueta })}</DialogTitle>
          <DialogDescription>{t("ativos.noPedido.ajuda")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar} className="space-y-4">
          <input type="hidden" name="plaqueta" value={plaqueta} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("ativos.campo.tipo")} htmlFor="np-tipoId">
              <SelectBox id="np-tipoId" name="tipoId" defaultValue={opcoes.tipos.some((x) => x.id === tipoId) ? tipoId : ""} required>
                <option value="" disabled>
                  {t("comum.escolha")}
                </option>
                {opcoes.tipos.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome}
                  </option>
                ))}
              </SelectBox>
            </Field>
            <Field label={t("ativos.noPedido.baseOrigem")} htmlFor="np-baseId">
              <SelectBox id="np-baseId" name="baseId" defaultValue={opcoes.baseId} required>
                <option value="" disabled>
                  {t("comum.escolha")}
                </option>
                {opcoes.bases.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </SelectBox>
            </Field>
            <AtivoCampos dados={{ estado: "BOM" }} prefixo="np-" />
          </div>
          {erro && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {erro}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" disabled={salvando}>
              {t(salvando ? "comum.salvando" : "ativos.noPedido.salvar")}
            </Button>
            <Button type="button" size="lg" variant="ghost" disabled={salvando} onClick={() => setAberto(false)}>
              {t("ativos.noPedido.voltar")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

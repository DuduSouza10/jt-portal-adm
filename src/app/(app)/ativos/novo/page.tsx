import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { baseScopeWhere } from "@/lib/permissions/check";
import { getT } from "@/i18n/server";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { param } from "@/components/pagination";
import { Card, CardContent } from "@/components/ui/card";
import { SelectBox } from "@/components/ui/combobox";
import { FotosAtivo } from "@/components/fotos-ativo";
import { CampoComCamera } from "@/components/campo-com-camera";
import { COM_CAMERA } from "@/modules/ativos/rules";
import { Input } from "@/components/ui/input";
import { tiposDeAtivo } from "@/modules/ativos/queries";
import { ATIVO_ESTADOS } from "@/modules/ativos/rules";
import { cadastrarAtivoAction } from "../actions";
import { PlaquetaInput } from "./plaqueta-input";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ativos.novo.titulo") };
}

const OPCIONAIS = ["marca", "modelo", "serie", "imei", "local", "notaFiscal", "observacao"] as const;

export default async function NovoAtivoPage(props: PageProps<"/ativos/novo">) {
  const user = await requirePermission("ativos.operar");
  const t = await getT();
  const scope = baseScopeWhere(user);
  const pendenciaId = param(await props.searchParams, "pendencia");
  const [tipos, bases, pendencia] = await Promise.all([
    tiposDeAtivo(),
    db.base.findMany({ where: { active: true, type: { not: "FRANQUIA" }, ...(scope && { AND: [scope] }) }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    // Item da planilha que ganhou etiqueta: já vem preenchido.
    pendenciaId ? db.ativoPendencia.findFirst({ where: { id: pendenciaId, ...(scope && { base: scope }) }, include: { fotos: { select: { id: true } } } }) : null,
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title={t("ativos.novo.titulo")} description={t("ativos.novo.descricao")} back={{ href: "/ativos", label: t("nav.ativos.label") }} />
      <Card className="max-w-3xl">
        <CardContent>
          <ActionForm action={cadastrarAtivoAction}>
            {pendencia && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
                <input type="hidden" name="pendenciaId" value={pendencia.id} />
                {pendencia.fotos.map((f) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={f.id} src={`/api/ativos/fotos/${f.id}`} alt={pendencia.nome} className="size-20 rounded-md border object-cover" />
                ))}
                <p className="font-medium">{pendencia.nome}</p>
              </div>
            )}
            <Field label={t("ativos.campo.plaqueta")} htmlFor="plaqueta">
              <PlaquetaInput />
            </Field>
            <Field label={t(pendencia ? "ativos.novo.fotosOpcionais" : "ativos.novo.fotos")} hint={t(pendencia ? "ativos.novo.fotosPendencia" : "ativos.novo.fotosDica")}>
              <FotosAtivo obrigatorias={!pendencia} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t("ativos.campo.tipo")} htmlFor="tipoId">
                <SelectBox id="tipoId" name="tipoId" defaultValue={pendencia?.tipoId ?? ""} required>
                  <option value="" disabled>
                    {t("comum.escolha")}
                  </option>
                  {tipos.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome}
                    </option>
                  ))}
                </SelectBox>
              </Field>
              <Field label={t("ativos.campo.base")} htmlFor="baseId">
                <SelectBox id="baseId" name="baseId" defaultValue={pendencia?.baseId ?? ""} required>
                  <option value="" disabled>
                    {t("comum.escolha")}
                  </option>
                  {bases.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </SelectBox>
              </Field>
              <Field label={t("ativos.campo.estado")} htmlFor="estado">
                <SelectBox id="estado" name="estado" defaultValue={pendencia?.estado ?? "BOM"}>
                  {ATIVO_ESTADOS.map((e) => (
                    <option key={e} value={e}>
                      {t(`ativos.estado.${e}`)}
                    </option>
                  ))}
                </SelectBox>
              </Field>
              {OPCIONAIS.map((c) => (
                <Field key={c} label={t(`ativos.campo.${c}`)} htmlFor={c}>
                  {COM_CAMERA.has(c) ? (
                    <CampoComCamera id={c} name={c} defaultValue={c === "serie" ? pendencia?.serie : ""} />
                  ) : (
                    <Input id={c} name={c} maxLength={300} defaultValue={c === "local" || c === "observacao" ? (pendencia?.[c] ?? "") : ""} />
                  )}
                </Field>
              ))}
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}

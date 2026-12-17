import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { isSubsetOf, scopeWithin } from "@/modules/acessos/rules";
import { usersScopeWhere } from "@/modules/acessos/queries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ActionForm } from "@/components/action-form";
import { CheckField, Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { getT } from "@/i18n/server";
import { profileText } from "@/i18n/labels";
import { resetPasswordAction, saveUserAction } from "../actions";
import { AcessoFields } from "./acesso-fields";
import { DesativarExcluir } from "./desativar-excluir";
import { SuporteCard } from "./suporte-card";
import { pedidoAberto, podeVerComo } from "@/modules/acessos/suporte-rules";
import { ultimoSuporte } from "@/modules/acessos/suporte.service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("usuarios.tituloUm") };
}

export default async function UserEditPage(props: PageProps<"/admin/usuarios/[id]">) {
  const me = await requirePermission("usuarios.ver");
  const t = await getT();
  const { id } = await props.params;
  const isNew = id === "novo";
  if (isNew && !can(me, "usuarios.editar")) notFound();

  const [user, profiles, regionals] = await Promise.all([
    // Fora do alcance do ator = "não encontrado" (E6).
    isNew ? null : db.user.findFirst({ where: { id, ...usersScopeWhere(me) }, include: { bases: true, regionals: true, profile: true } }),
    db.accessProfile.findMany({ orderBy: { name: "asc" } }),
    // Só oferece regionais/bases do alcance do ator.
    db.regional.findMany({
      where: { active: true, ...(me.scope !== "GLOBAL" && me.scope !== "FRANQUIAS" && { OR: [{ id: { in: [...me.regionalIds] } }, { bases: { some: { id: { in: [...me.baseIds] } } } }] }) },
      orderBy: { code: "asc" },
      include: {
        bases: {
          where: { active: true, ...((me.scope === "BASE" || me.scope === "FRANQUIA") && { id: { in: [...me.baseIds] } }), ...(me.scope === "FRANQUIAS" && { OR: [{ type: "FRANQUIA" as const }, { id: { in: [...me.baseIds] } }] }) },
          orderBy: { code: "asc" },
        },
      },
    }),
  ]);
  if (!isNew && !user) notFound();

  // Só pode editar quem tem permissão E não está mexendo em alguém "acima" dele.
  const editable =
    can(me, "usuarios.editar") &&
    (!user || (isSubsetOf(user.profile.permissions, me.permissions) && scopeWithin(user.profile.scope, me.scope)));
  // Só oferece perfis que o usuário logado pode conceder.
  const grantable = profiles.filter(
    (p) => (isSubsetOf(p.permissions, me.permissions) && scopeWithin(p.scope, me.scope)) || p.id === user?.profileId,
  );
  // E31: modo suporte (ver o sistema como a pessoa, com a liberação dela).
  const suporte =
    user && can(me, "suporte.ver_como") && !me.suporte && podeVerComo(me, { id: user.id, active: user.active, permissions: user.profile.permissions })
      ? await ultimoSuporte(me.id, user.id)
      : undefined;
  const agora = new Date();
  const userBases = new Set(user?.bases.map((b) => b.baseId));
  const userRegionals = new Set(user?.regionals.map((r) => r.regionalId));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title={isNew ? t("usuarios.novo") : user!.name} back={{ href: "/admin/usuarios", label: t("usuarios.titulo") }} />
      <Card>
        <CardContent>
          <fieldset disabled={!editable} className="contents">
            <ActionForm action={saveUserAction.bind(null, user?.id ?? null)}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("usuarios.nome")} htmlFor="name">
                  <Input id="name" name="name" defaultValue={user?.name} required />
                </Field>
                <Field label={t("usuarios.login")} htmlFor="login" hint={t("usuarios.loginDica")}>
                  <Input id="login" name="login" defaultValue={user?.login} required autoCapitalize="none" />
                </Field>
                <Field label={t("usuarios.email")} htmlFor="email" hint={t("usuarios.emailDica")}>
                  <Input id="email" name="email" type="email" defaultValue={user?.email ?? ""} />
                </Field>
                <Field label={t("usuarios.telefone")} htmlFor="phone">
                  <Input id="phone" name="phone" defaultValue={user?.phone ?? ""} />
                </Field>
                <Field label={t("usuarios.matricula")} htmlFor="registration" hint={t("usuarios.matriculaDica")}>
                  <Input id="registration" name="registration" defaultValue={user?.registration ?? ""} />
                </Field>
                <Field label={t("usuarios.feishuOpenId")} htmlFor="feishuOpenId" hint={t("usuarios.feishuOpenIdDica")}>
                  <Input id="feishuOpenId" name="feishuOpenId" defaultValue={user?.feishuOpenId ?? ""} autoCapitalize="none" />
                </Field>
              </div>
              <AcessoFields
                profiles={grantable.map((p) => ({ id: p.id, label: `${profileText(t, p).name} (${t(`alcanceUsuario.${p.scope}`)})`, scope: p.scope, franquia: p.scope === "FRANQUIA" || p.permissions.includes("franquias.ver") }))}
                regionals={regionals.map((r) => ({ id: r.id, code: r.code, name: r.name, bases: r.bases.map((b) => ({ id: b.id, code: b.code, name: b.name, type: b.type })) }))}
                profileId={user?.profileId ?? ""}
                baseIds={[...userBases]}
                regionalIds={[...userRegionals]}
                podeCriar={editable && can(me, "estrutura.editar")}
              />
              <CheckField
                name="active"
                label={t("usuarios.ativo")}
                defaultChecked={user?.active ?? true}
              />
              {isNew && (
                <p className="text-sm text-muted-foreground">{t("usuarios.senhaTemporaria")}</p>
              )}
            </ActionForm>
          </fieldset>
        </CardContent>
      </Card>

      {!isNew && editable && (
        <Card>
          <CardHeader>
            <CardTitle>{t("usuarios.resetTitulo")}</CardTitle>
            <CardDescription>{t("usuarios.resetDescricao")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={resetPasswordAction.bind(null, user!.id)}
              submitLabel={t("usuarios.resetBotao")}
              variant="outline"
            />
          </CardContent>
        </Card>
      )}

      {suporte !== undefined && (
        <SuporteCard
          alvoId={user!.id}
          nome={user!.name}
          ultimo={suporte && { id: suporte.id, status: suporte.status, expiraEm: suporte.expiraEm?.toISOString() ?? null, aberto: suporte.status === "LIBERADO" ? !!suporte.expiraEm && suporte.expiraEm > agora : pedidoAberto(suporte, agora) }}
        />
      )}

      {!isNew && editable && user!.id !== me.id && (
        <Card>
          <CardHeader>
            <CardTitle>{t("usuarios.desativarTitulo")}</CardTitle>
            <CardDescription>{t("usuarios.desativarDescricao")}</CardDescription>
          </CardHeader>
          <CardContent>
            <DesativarExcluir
              user={{ id: user!.id, name: user!.name, login: user!.login, active: user!.active }}
              podeExcluir={can(me, "usuarios.excluir")}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

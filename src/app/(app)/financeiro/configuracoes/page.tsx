import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/form-field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getT } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { getFinConfig } from "@/modules/financeiro/service";
import { limparTesteAction, salvarFinConfigAction } from "../actions";
import { FinanceiroNav } from "../nav";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("financeiro.abas.config") };
}

export default async function ConfigFinPage() {
  await requirePermission("financeiro.gerenciar");
  const [t, cfg] = await Promise.all([getT(), getFinConfig()]);
  const n = (v: number) => String(v).replace(".", ",");
  return (
    <div className="space-y-4">
      <FinanceiroNav current="config" />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("financeiro.config.titulo")}</CardTitle>
          <CardDescription>{t("financeiro.config.ajuda")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={salvarFinConfigAction}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("financeiro.config.taxa")} htmlFor="taxa" hint={t("financeiro.config.taxaAjuda")}>
                <Input id="taxa" name="taxa" inputMode="decimal" defaultValue={n(cfg.taxa)} />
              </Field>
              <Field label={t("financeiro.config.limite")} htmlFor="limite" hint={t("financeiro.config.limiteAjuda")}>
                <Input id="limite" name="limite" inputMode="decimal" defaultValue={n(cfg.limite)} />
              </Field>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("financeiro.config.limpar")}</CardTitle>
          <CardDescription>{t("financeiro.config.limparAjuda")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={limparTesteAction} submitLabel={t("financeiro.config.limpar")} variant="destructive">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirma" required className="size-4 accent-primary" /> {t("financeiro.config.confirma")}
            </label>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}

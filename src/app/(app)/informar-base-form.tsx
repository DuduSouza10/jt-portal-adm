import { ActionForm } from "@/components/action-form";
import { SelectBox } from "@/components/ui/combobox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import type { CurrentUser } from "@/lib/auth/session";
import { basesParaInformar } from "@/modules/acessos/informar-base.service";
import { informarBaseAction } from "./informar-base-action";

/** E28: quem está aguardando liberação informa a própria base (o departamento do Feishu pode estar errado). */
export async function InformarBaseForm({ user }: { user: CurrentUser }) {
  const t = await getT();
  const bases = await basesParaInformar();
  const atual = user.bases[0];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("informarBase.titulo")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("informarBase.texto")}</p>
      </CardHeader>
      <CardContent>
        <ActionForm action={informarBaseAction} submitLabel={t("informarBase.enviar")}>
          <SelectBox name="baseId" defaultValue={atual?.id ?? ""} searchable required className="max-w-md" aria-label={t("informarBase.titulo")}>
            <option value="">{t("informarBase.escolha")}</option>
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </SelectBox>
        </ActionForm>
      </CardContent>
    </Card>
  );
}

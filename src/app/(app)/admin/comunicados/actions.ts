"use server";

import { after } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { processOutbox } from "@/lib/feishu/outbox";
import { errorInfo, logger } from "@/lib/logger";
import { DESTINOS } from "@/modules/comunicados/rules";
import { enviarComunicado, testarComunicado } from "@/modules/comunicados/service";

const schema = z.object({
  regionalId: z.string().optional().transform((v) => v || null),
  alvo: z.enum(["grupos", "pessoas", "ambos"]),
  destino: z.enum(DESTINOS).default("inicio"),
  titulo: z.string().trim().min(1, "Escreva o título do comunicado.").max(80),
  texto: z.string().trim().min(1, "Escreva o texto do comunicado.").max(2000),
  anexoId: z.string().optional().transform((v) => v || null),
});

export async function enviarComunicadoAction(_: FormState, form: FormData): Promise<FormState> {
  return runAction("comunicado.enviar", async () => {
    const user = await requirePermission("comunicados.enviar");
    const parsed = schema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    if (form.get("teste") === "1") {
      await testarComunicado(user, parsed.data);
      after(async () => {
        try {
          await processOutbox();
        } catch (e) {
          logger.error("comunicado.flush_failed", errorInfo(e));
        }
      });
      // Sem ok: o formulário não é limpo, para enviar de verdade depois do teste.
      return { message: "Teste enviado para o seu Feishu. Confira no privado do bot." };
    }
    const r = await enviarComunicado(user, parsed.data);
    // Envia logo depois da resposta, em lotes; o que sobrar ou falhar o agendador termina.
    after(async () => {
      try {
        for (let i = 0; i < 20; i++) if (!(await processOutbox()).due) break;
      } catch (e) {
        logger.error("comunicado.flush_failed", errorInfo(e));
      }
    });
    return { ok: true, message: `Comunicado enviado para ${r.grupos} grupo(s) e ${r.pessoas} pessoa(s). Pode levar alguns minutos para chegar a todos.` };
  });
}

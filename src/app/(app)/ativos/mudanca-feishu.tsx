import { TriangleAlert } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";

/** Uma mudança que iria para o Feishu Base: campo, valor de hoje e valor novo. Os nomes dos campos são os da matriz. */
export function MudancaFeishu({ campos, pendencias }: { campos: Prisma.JsonValue; pendencias: Prisma.JsonValue }) {
  return (
    <div className="space-y-2 text-sm">
      {Object.entries(campos as Record<string, { de: string; para: string }>).map(([campo, { de, para }]) => (
        <div key={campo}>
          <p className="text-xs text-muted-foreground">{campo}</p>
          <p>
            <span className="text-muted-foreground line-through">{de || "—"}</span> → <span className="font-medium">{para || "—"}</span>
          </p>
        </div>
      ))}
      {(pendencias as string[]).map((p) => (
        <p key={p} className="flex gap-1 text-xs font-medium text-warning">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden /> {p}
        </p>
      ))}
    </div>
  );
}

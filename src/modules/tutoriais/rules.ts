import type { Permission } from "@/lib/permissions/catalog";

/**
 * E34 — vídeos de ajuda. O vídeo fica no YouTube ("não listado"); aqui só se guarda o código dele, e nada é carregado
 * antes do clique. Regras puras, testadas em rules.test.ts.
 */
export const TUTORIAIS = [
  // Criar conta aparece no login e no cadastro (público); na página Tutoriais, só para quem cadastra os vídeos conferir.
  { key: "criarConta", permission: "configuracoes.editar" },
  { key: "solicitar", permission: "solicitacoes.criar" },
  { key: "separacao", permission: "expedicao.separar" },
  { key: "expedicao", permission: "expedicao.enviar" },
  { key: "ativos", permission: "ativos.operar" },
] as const satisfies readonly { key: string; permission: Permission }[];

export type TutorialKey = (typeof TUTORIAIS)[number]["key"];
/** Código do vídeo no YouTube de cada assunto. Sem vídeo = sem botão. */
export type Videos = Partial<Record<TutorialKey, string>>;

const ID = /^[A-Za-z0-9_-]{11}$/;

/** Link do YouTube (normal, curto, Shorts, incorporado) → código do vídeo. Qualquer outro endereço → null. */
export function idDoYoutube(link: string): string | null {
  let u: URL;
  try {
    const s = link.trim();
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const partes = u.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;
  if (host === "youtu.be") id = partes[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") id = partes[0] === "watch" ? u.searchParams.get("v") : ["shorts", "embed", "live"].includes(partes[0]) ? partes[1] : null;
  return id && ID.test(id) ? id : null;
}

export const linkDoVideo = (id: string) => `https://youtu.be/${id}`;

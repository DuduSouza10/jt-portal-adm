import "server-only";
import { errorInfo, logger } from "@/lib/logger";

/**
 * Armazenamento de arquivos: Supabase Storage, pasta (bucket) PRIVADA, só com fetch. Ninguém abre o arquivo pelo endereço
 * do Supabase: quem entrega é sempre uma rota do portal, depois de conferir a permissão.
 * Sem SUPABASE_URL e SUPABASE_SECRET_KEY não há armazenamento (desenvolvimento local e testes).
 */
const BUCKET = "portal-ativos";
const LIMITE = 3 * 1024 * 1024;
const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const ESPERA = 15_000;

function config() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const chave = process.env.SUPABASE_SECRET_KEY?.trim();
  return url && chave ? { url, chave } : null;
}
export const temArmazenamento = () => config() !== null;

async function chamar(caminho: string, init: RequestInit = {}) {
  const c = config();
  if (!c) throw new Error("Armazenamento de arquivos não configurado (SUPABASE_URL e SUPABASE_SECRET_KEY).");
  const headers = new Headers(init.headers);
  headers.set("apikey", c.chave);
  // A chave nova (sb_secret_...) vai só no apikey; a antiga (service_role, um JWT) também precisa do Authorization.
  if (c.chave.startsWith("eyJ")) headers.set("Authorization", `Bearer ${c.chave}`);
  return fetch(`${c.url}/storage/v1${caminho}`, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(ESPERA) });
}

/** O Storage responde "Bucket not found" com HTTP 400 ou 404, conforme a versão. O texto do erro nunca tem a chave. */
const motivo = async (r: Response) => `HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`;

export async function guardarArquivo(caminho: string, bytes: Uint8Array<ArrayBuffer>, mime: string) {
  const enviar = () => chamar(`/object/${BUCKET}/${caminho}`, { method: "POST", headers: { "Content-Type": mime }, body: bytes });
  let r = await enviar();
  if (!r.ok) {
    const erro = await motivo(r);
    if (!/bucket not found/i.test(erro)) throw new Error(`Guardar arquivo: ${erro}`);
    // Primeiro uso: cria a pasta privada. Duas fotos ao mesmo tempo podem tentar juntas; a segunda recebe "já existe".
    const b = await chamar("/bucket", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: LIMITE, allowed_mime_types: TIPOS }),
    });
    if (!b.ok) logger.warn("arquivos.bucket", { erro: await motivo(b) });
    r = await enviar();
    if (!r.ok) throw new Error(`Guardar arquivo: ${await motivo(r)}`);
  }
}

/** Null = o arquivo não existe mais. Outro problema (rede, chave) é erro, para não parecer que a foto sumiu. */
export async function lerArquivo(caminho: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const r = await chamar(`/object/authenticated/${BUCKET}/${caminho}`);
  if (r.ok) return new Uint8Array(await r.arrayBuffer());
  const erro = await motivo(r);
  if (/not.?found/i.test(erro)) return null;
  throw new Error(`Ler arquivo: ${erro}`);
}

/** Nunca derruba a ação de quem chamou: um arquivo que sobrar só ocupa espaço, e fica anotado no log. */
export async function apagarArquivos(caminhos: string[]) {
  for (let i = 0; i < caminhos.length; i += 500) {
    const prefixes = caminhos.slice(i, i + 500);
    try {
      const r = await chamar(`/object/${BUCKET}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes }) });
      if (!r.ok) throw new Error(await motivo(r));
    } catch (e) {
      logger.error("arquivos.apagar", { n: prefixes.length, primeiro: prefixes[0], ...errorInfo(e) });
    }
  }
}

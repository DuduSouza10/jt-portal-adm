import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apagarArquivos, guardarArquivo, lerArquivo, temArmazenamento } from "./arquivos";

const pedidos: { metodo: string; url: string; headers: Headers; body: unknown }[] = [];
const responder = (...rs: (Response | Error)[]) =>
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    pedidos.push({ metodo: init.method ?? "GET", url, headers: new Headers(init.headers), body: init.body });
    const r = rs.shift() ?? new Response("{}");
    if (r instanceof Error) throw r;
    return r;
  });
const erro = (status: number, message: string) => new Response(JSON.stringify({ statusCode: "404", error: "x", message }), { status });
const foto = new Uint8Array([1, 2, 3]);

beforeEach(() => {
  pedidos.length = 0;
  vi.stubEnv("SUPABASE_URL", "https://exemplo.supabase.co/");
  vi.stubEnv("SUPABASE_SECRET_KEY", "chave-de-teste");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("armazenamento de arquivos", () => {
  it("só existe com o endereço e a chave", () => {
    expect(temArmazenamento()).toBe(true);
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(temArmazenamento()).toBe(false);
  });

  it("guarda, lê e apaga na pasta privada, com a chave só no apikey", async () => {
    responder(new Response("{}"), new Response(foto), new Response("[]"));
    await guardarArquivo("fotos/a.jpeg", foto, "image/jpeg");
    expect(await lerArquivo("fotos/a.jpeg")).toEqual(foto);
    await apagarArquivos(["fotos/a.jpeg"]);
    expect(pedidos.map((p) => `${p.metodo} ${p.url}`)).toEqual([
      "POST https://exemplo.supabase.co/storage/v1/object/portal-ativos/fotos/a.jpeg",
      "GET https://exemplo.supabase.co/storage/v1/object/authenticated/portal-ativos/fotos/a.jpeg",
      "DELETE https://exemplo.supabase.co/storage/v1/object/portal-ativos",
    ]);
    expect(pedidos[0].headers.get("content-type")).toBe("image/jpeg");
    expect(pedidos[0].headers.get("apikey")).toBe("chave-de-teste");
    expect(pedidos[0].headers.has("authorization")).toBe(false);
    expect(pedidos[2].body).toBe('{"prefixes":["fotos/a.jpeg"]}');
  });

  it("chave antiga (JWT) também vai no Authorization", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "eyJteste");
    responder();
    await guardarArquivo("a", foto, "image/jpeg");
    expect(pedidos[0].headers.get("authorization")).toBe("Bearer eyJteste");
  });

  it("no primeiro uso cria a pasta, privada, e manda a foto de novo", async () => {
    responder(erro(400, "Bucket not found"));
    await guardarArquivo("a", foto, "image/jpeg");
    expect(pedidos.map((p) => p.url.split("/v1")[1])).toEqual(["/object/portal-ativos/a", "/bucket", "/object/portal-ativos/a"]);
    expect(JSON.parse(pedidos[1].body as string)).toMatchObject({ id: "portal-ativos", public: false });
  });

  it("arquivo que não existe é null; chave errada ou queda é erro", async () => {
    responder(erro(400, "Object not found"), erro(401, "Invalid API key"), new Error("rede"));
    expect(await lerArquivo("a")).toBeNull();
    await expect(lerArquivo("a")).rejects.toThrow(/401/);
    await expect(lerArquivo("a")).rejects.toThrow("rede");
  });

  it("falha ao apagar não derruba quem chamou, só fica no log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    responder(new Error("rede"));
    await apagarArquivos(["a"]);
    expect(log).toHaveBeenCalledOnce();
  });
});

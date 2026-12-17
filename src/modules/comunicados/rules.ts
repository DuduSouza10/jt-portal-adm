/** Para quem vai o comunicado (E33). */
export type Alvo = "grupos" | "pessoas" | "ambos";

/** Para onde o botão do cartão leva. "reclamacoes" abre o questionário (E35). */
export const DESTINOS = ["inicio", "reclamacoes"] as const;
export type Destino = (typeof DESTINOS)[number];
export const botaoDe = (destino: Destino, appUrl: string) =>
  destino === "reclamacoes" ? { url: `${appUrl}/reclamar`, rotulo: "Responder o questionário" } : { url: appUrl, rotulo: "Abrir o Supply Dock" };

/** Filtra os destinatários pelo alvo escolhido. Função pura (testada). */
export function publicoDe<T>(todos: { grupos: T[]; pessoas: T[] }, alvo: Alvo) {
  return { grupos: alvo === "pessoas" ? [] : todos.grupos, pessoas: alvo === "grupos" ? [] : todos.pessoas };
}

/** Evento da fila do Feishu de um comunicado: liga as mensagens à auditoria. */
export const eventoDe = (id: string) => `comunicado:${id}`;

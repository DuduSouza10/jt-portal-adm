/** Para quem vai o comunicado (E33). */
export type Alvo = "grupos" | "pessoas" | "ambos";

/** Filtra os destinatários pelo alvo escolhido. Função pura (testada). */
export function publicoDe<T>(todos: { grupos: T[]; pessoas: T[] }, alvo: Alvo) {
  return { grupos: alvo === "pessoas" ? [] : todos.grupos, pessoas: alvo === "grupos" ? [] : todos.pessoas };
}

/** Evento da fila do Feishu de um comunicado: liga as mensagens à auditoria. */
export const eventoDe = (id: string) => `comunicado:${id}`;

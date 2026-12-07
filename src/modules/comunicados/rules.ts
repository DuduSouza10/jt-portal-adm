/** Para quem vai o comunicado (E33). */
export type Alvo = "grupos" | "pessoas" | "ambos";

/** Filtra os destinatários pelo alvo escolhido. Função pura (testada). */
export function publicoDe<T>(todos: { grupos: T[]; pessoas: T[] }, alvo: Alvo) {
  return { grupos: alvo === "pessoas" ? [] : todos.grupos, pessoas: alvo === "grupos" ? [] : todos.pessoas };
}

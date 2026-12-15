"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, type FormEvent } from "react";
import type { FormState } from "@/lib/action-result";

/**
 * O envio falhou antes de chegar ao código da action. Sem isto, o navegador trocava a tela inteira por "This page
 * couldn't load" e a pessoa perdia o que digitou (2026-12-15: bases com a página aberta durante uma publicação).
 */
export function falhaDeEnvio(e: unknown): FormState {
  unstable_rethrow(e); // redirect e notFound seguem o caminho normal
  if (unstable_isUnrecognizedActionError(e)) return { error: "O sistema foi atualizado enquanto esta página estava aberta. Nada foi enviado: atualize a página e envie de novo.", recarregar: true };
  if (e instanceof TypeError) return { error: "Sem resposta do sistema. Confira a internet e veja se já foi salvo antes de enviar de novo." };
  throw e;
}

/**
 * Igual ao `useActionState`, mas o formulário NÃO perde o que a pessoa digitou quando a action devolve erro.
 *
 * Por quê: com `<form action={fn}>`, o React 19 limpa todos os campos depois de qualquer envio, inclusive
 * quando volta "E-mail inválido.", e a pessoa precisa digitar tudo de novo. Aqui o envio é feito pelo
 * `onSubmit` (sem a limpeza automática) e os campos só voltam ao valor inicial quando a action deu certo.
 *
 * Uso:
 *   const { state, pending, formProps } = useKeepForm(minhaAction, {});
 *   <form {...formProps} className="...">
 *
 * Decisão do Diogo (2026-11-16), Issue #18. Regra de interface: todo formulário com action usa isto.
 */
export function useKeepForm<S extends object>(action: (state: S, form: FormData) => Promise<S>, initial: S) {
  const [state, dispatch, pending] = useActionState<S, FormData>(async (s, f) => {
    try {
      return await action(s as S, f);
    } catch (e) {
      return falhaDeEnvio(e) as S;
    }
  }, initial as Awaited<S>);
  const ref = useRef<HTMLFormElement>(null);

  // Deu certo e a página continuou aberta (ex.: "Senha alterada"): volta aos valores iniciais.
  useEffect(() => {
    if ((state as { ok?: boolean }).ok) ref.current?.reset();
  }, [state]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    // O submitter entra no FormData (botões com name/value, como "Aprovar" ou "Recusar").
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => dispatch(fd));
  }

  return { state, pending, formProps: { ref, onSubmit } };
}

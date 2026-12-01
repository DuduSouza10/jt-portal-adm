import Link from "next/link";
import { Fragment } from "react";

/** Caminhos do portal que viram link nas mensagens do assistente (ex.: /solicitacoes/abc). */
const CAMINHO = /(\/(?:solicitacoes|franquias|minhas-bases|conta)(?:\/[\w-]+)*)/g;

/** Texto simples em que os caminhos do portal ficam clicáveis. */
export function TextoComLinks({ texto }: { texto: string }) {
  const partes = texto.split(CAMINHO);
  return (
    <>
      {partes.map((p, i) =>
        i % 2 === 1 ? (
          <Link key={i} href={p} className="font-medium underline underline-offset-2">
            {p}
          </Link>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

"use client";

import { useEffect } from "react";

/**
 * S36: o botão "Responder" do Feishu abre o pedido em #mensagens. A página chega em partes, e o navegador procura a
 * conversa antes de ela existir: aqui ela já está na tela.
 */
export function IrParaMensagens() {
  useEffect(() => {
    if (window.location.hash !== "#mensagens") return;
    const id = setTimeout(() => document.getElementById("mensagens")?.scrollIntoView(), 100);
    return () => clearTimeout(id);
  }, []);
  return null;
}

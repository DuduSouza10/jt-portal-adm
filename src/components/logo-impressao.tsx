/**
 * Logo da J&T Express para as folhas impressas (guia de separação, papel de envio e o que vier depois).
 * Vermelho de marca, igual no tema claro e no escuro, porque o papel é sempre branco. O tamanho vem do
 * `className` de quem usa; a proporção do desenho (cerca de 4,8 : 1) se mantém pela altura.
 */
export function LogoImpressao({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-jt-express.svg" alt="J&T Express" className={className} />;
}

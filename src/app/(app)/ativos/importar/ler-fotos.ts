/** Fotos da planilha, no navegador: reduz para envio e lê o QR da etiqueta. O leitor só é baixado nesta tela. */

const LADO_ENVIO = 1200;
const LADOS_QR = [1600, 900];

const desenhar = (img: ImageBitmap, lado: number) => {
  const escala = Math.min(1, lado / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * escala));
  c.height = Math.max(1, Math.round(img.height * escala));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; // PNG transparente viraria preto no JPEG
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return { c, g };
};

/** Deixa a tela respirar entre uma tentativa e outra. */
const pausa = () => new Promise((r) => setTimeout(r));

export async function criarLeitorDeFotos() {
  const z = await import("@zxing/library");
  const dicas = new Map();
  dicas.set(z.DecodeHintType.TRY_HARDER, true);
  dicas.set(z.DecodeHintType.POSSIBLE_FORMATS, [z.BarcodeFormat.QR_CODE]);

  const tentar = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    const { data } = g.getImageData(x, y, w, h);
    const cinza = new Uint8ClampedArray(w * h);
    for (let i = 0; i < cinza.length; i++) cinza[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
    const fonte = new z.RGBLuminanceSource(cinza, w, h);
    for (const Binarizador of [z.HybridBinarizer, z.GlobalHistogramBinarizer]) {
      try {
        const leitor = new z.MultiFormatReader();
        leitor.setHints(dicas);
        return leitor.decode(new z.BinaryBitmap(new Binarizador(fonte))).getText();
      } catch {
        // Sem QR neste recorte: tenta o próximo.
      }
    }
    return null;
  };

  /** Foto inteira em dois tamanhos e, se não achar, em pedaços (etiqueta pequena no canto). */
  async function qr(img: ImageBitmap) {
    for (const lado of LADOS_QR) {
      const { c, g } = desenhar(img, lado);
      for (const partes of [1, 2, 3]) {
        const w = Math.min(c.width, Math.ceil((c.width / partes) * 1.3));
        const h = Math.min(c.height, Math.ceil((c.height / partes) * 1.3));
        for (let a = 0; a < partes; a++)
          for (let b = 0; b < partes; b++) {
            const r = tentar(g, Math.min(c.width - w, Math.floor((a * c.width) / partes)), Math.min(c.height - h, Math.floor((b * c.height) / partes)), w, h);
            if (r) return r;
            await pausa();
          }
      }
    }
    return null;
  }

  return async (bytes: Uint8Array, lerQr: boolean): Promise<{ blob: Blob; qr: string | null } | null> => {
    try {
      const img = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
      const { c } = desenhar(img, LADO_ENVIO);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.7));
      const texto = lerQr ? await qr(img) : null;
      img.close();
      return blob && { blob, qr: texto };
    } catch {
      return null; // formato que o navegador não abre (ex.: WMF): segue sem a foto
    }
  };
}

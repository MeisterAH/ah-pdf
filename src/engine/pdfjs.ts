import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const assets = new URL("pdfjs/", document.baseURI).href;

export type PdfDoc = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;
export { pdfjs };

export function loadPdf(bytes: Uint8Array): Promise<PdfDoc> {
  // pdf.js transfers the buffer to its worker, so always hand it a private copy.
  return pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: assets + "standard_fonts/",
    wasmUrl: assets + "wasm/",
    iccUrl: assets + "iccs/",
  }).promise;
}

export async function renderThumb(doc: PdfDoc, pageNo: number, width: number): Promise<string> {
  const page = await doc.getPage(pageNo + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / vp1.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas.toDataURL("image/jpeg", 0.8);
}

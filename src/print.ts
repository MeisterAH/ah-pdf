import type { DocTab } from "./store/store";
import { useApp } from "./store/store";

// Renders every page to an image at print resolution and hands the result to Chromium's print dialog.
export async function printDoc(tab: DocTab) {
  const { set } = useApp.getState();
  const root = document.getElementById("print-root")!;
  root.replaceChildren();
  try {
    for (let i = 1; i <= tab.pdf.numPages; i++) {
      set({ busy: `Druck wird vorbereitet … ${i}/${tab.pdf.numPages}` });
      const page = await tab.pdf.getPage(i);
      const vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvas, viewport: vp, intent: "print" }).promise;
      const img = new Image();
      img.src = canvas.toDataURL("image/jpeg", 0.92);
      img.className = vp.width > vp.height ? "landscape" : "";
      root.appendChild(img);
      await img.decode();
    }
  } finally {
    set({ busy: null });
  }
  window.print();
  root.replaceChildren();
}

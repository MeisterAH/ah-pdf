import { memo, useEffect, useRef, useState } from "react";
import { pdfjs } from "../engine/pdfjs";
import { notifyPainted, useApp, type DocTab } from "../store/store";
import type { PageSize } from "./Viewer";
import { PageOverlay } from "./PageOverlay";

interface Props {
  tab: DocTab;
  index: number;
  size: PageSize;
  scale: number;
  rotation: number;
  active: boolean;
}

interface LinkBox {
  rect: [number, number, number, number];
  url?: string;
  dest?: unknown;
}

export const PageView = memo(function PageView({ tab, index, size, scale, rotation, active }: Props) {
  const holderRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<LinkBox[]>([]);
  const mode = useApp((s) => s.mode);
  const goToPage = useApp((s) => s.goToPage);
  const w = Math.floor(size.w * scale);
  const h = Math.floor(size.h * scale);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let task: ReturnType<pdfjs.PDFPageProxy["render"]> | null = null;
    let textLayer: pdfjs.TextLayer | null = null;
    const timer = setTimeout(async () => {
      const page = await tab.pdf.getPage(index + 1);
      if (cancelled) return;
      const rot = (page.rotate + rotation) % 360;
      const viewport = page.getViewport({ scale, rotation: rot });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.className = "page-canvas";
      task = page.render({
        canvas,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
      });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (cancelled || !holderRef.current) return;
      holderRef.current.replaceChildren(canvas);
      notifyPainted(tab.pdf, index);

      const tl = textRef.current;
      if (tl) {
        tl.replaceChildren();
        tl.style.setProperty("--scale-factor", String(scale));
        tl.style.setProperty("--total-scale-factor", String(scale));
        textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport });
        textLayer.render().catch(() => undefined);
      }

      const annots = await page.getAnnotations({ intent: "display" });
      if (cancelled) return;
      setLinks(
        annots
          .filter((a: any) => a.subtype === "Link" && (a.url || a.dest))
          .map((a: any) => {
            const [x0, y0] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]);
            const [x1, y1] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
            return {
              rect: [Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)] as LinkBox["rect"],
              url: a.url,
              dest: a.dest,
            };
          }),
      );
    }, 30);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
      textLayer?.cancel();
    };
  }, [tab.pdf, index, scale, rotation, active]);

  async function followLink(l: LinkBox) {
    if (l.url) {
      window.open(l.url, "_blank");
      return;
    }
    try {
      const dest = typeof l.dest === "string" ? await tab.pdf.getDestination(l.dest) : (l.dest as any[]);
      if (!dest) return;
      const pageIndex = typeof dest[0] === "number" ? dest[0] : await tab.pdf.getPageIndex(dest[0]);
      goToPage(pageIndex);
    } catch {
      /* broken link */
    }
  }

  const hits = tab.search.hits;
  const current = hits[tab.search.index];

  return (
    <div className="page" style={{ width: w, height: h }} data-page={index}>
      <div className="page-canvas-holder" ref={holderRef} />
      <div className={`textLayer ${mode === "view" || mode === "annotate" ? "" : "is-hidden"}`} ref={textRef} />
      {mode === "view" &&
        links.map((l, i) => (
          <a
            key={i}
            className="page-link"
            title={l.url ?? "Gehe zu"}
            style={{ left: l.rect[0], top: l.rect[1], width: l.rect[2], height: l.rect[3] }}
            onClick={(e) => {
              e.preventDefault();
              followLink(l);
            }}
          />
        ))}
      {rotation === 0 &&
        hits.map((hit, hi) =>
          hit.page !== index
            ? null
            : hit.quads.map((q, qi) => (
                <div
                  key={`${hi}-${qi}`}
                  className={`search-hit ${hit === current ? "is-current" : ""}`}
                  style={{
                    left: Math.min(q[0], q[4]) * scale,
                    top: Math.min(q[1], q[3]) * scale,
                    width: (Math.max(q[2], q[6]) - Math.min(q[0], q[4])) * scale,
                    height: (Math.max(q[5], q[7]) - Math.min(q[1], q[3])) * scale,
                  }}
                />
              )),
        )}
      {rotation === 0 && active && <PageOverlay tab={tab} index={index} scale={scale} width={w} height={h} />}
    </div>
  );
});

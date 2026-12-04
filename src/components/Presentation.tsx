import { useEffect, useRef, useState } from "react";
import { useApp, type DocTab } from "../store/store";

export function Presentation({ tab }: { tab: DocTab }) {
  const set = useApp((s) => s.set);
  const [page, setPage] = useState(tab.page);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.ah.setFullscreen(true);
    return () => window.ah.setFullscreen(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) setPage((p) => Math.min(tab.pageCount - 1, p + 1));
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) setPage((p) => Math.max(0, p - 1));
      else if (e.key === "Home") setPage(0);
      else if (e.key === "End") setPage(tab.pageCount - 1);
      else if (e.key === "Escape" || e.key === "F5") set({ presenting: false });
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab.pageCount, set]);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const p = await tab.pdf.getPage(page + 1);
      const vp1 = p.getViewport({ scale: 1 });
      const scale = Math.min(window.innerWidth / vp1.width, window.innerHeight / vp1.height);
      const dpr = window.devicePixelRatio || 1;
      const vp = p.getViewport({ scale: scale * dpr });
      const canvas = document.createElement("canvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      canvas.style.width = `${vp.width / dpr}px`;
      canvas.style.height = `${vp.height / dpr}px`;
      await p.render({ canvas, viewport: vp }).promise;
      if (!cancelled) holder.current?.replaceChildren(canvas);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [page, tab.pdf]);

  return (
    <div
      className="presentation"
      onClick={(e) => setPage((p) => (e.clientX < window.innerWidth / 3 ? Math.max(0, p - 1) : Math.min(tab.pageCount - 1, p + 1)))}
      onContextMenu={(e) => {
        e.preventDefault();
        setPage((p) => Math.max(0, p - 1));
      }}
    >
      <div ref={holder} />
      <span className="presentation-count">
        {page + 1} / {tab.pageCount}
      </span>
    </div>
  );
}

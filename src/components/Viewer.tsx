import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp, type DocTab } from "../store/store";
import { PageView } from "./PageView";

export interface PageSize {
  w: number;
  h: number;
}

const GAP = 20;
const PAD = 32;

export function useScale(tab: DocTab, sizes: PageSize[], box: { w: number; h: number }) {
  return useMemo(() => {
    if (!sizes.length || !box.w) return tab.zoom;
    const maxW = Math.max(...sizes.map((s) => s.w)) * (tab.spread ? 2 : 1) + (tab.spread ? GAP : 0);
    const maxH = Math.max(...sizes.map((s) => s.h));
    if (tab.fit === "width") return Math.min(4, Math.max(0.25, (box.w - PAD * 2) / maxW));
    if (tab.fit === "page") return Math.min(4, Math.max(0.1, Math.min((box.w - PAD * 2) / maxW, (box.h - PAD * 2) / maxH)));
    return tab.zoom;
  }, [tab.fit, tab.zoom, tab.spread, sizes, box.w, box.h]);
}

export function Viewer({ tab }: { tab: DocTab }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const mode = useApp((s) => s.mode);
  const scrollRequest = useApp((s) => s.scrollRequest);
  const updateTab = useApp((s) => s.updateTab);
  const rotation = mode === "view" ? tab.rotation : 0;
  const scale = useScale(tab, sizes, box);
  const prevScale = useRef(scale);
  useEffect(() => useApp.setState({ scale }), [scale]);

  // Padding changes (floating glass sidebar, style switch) don't resize the element, so re-measure on those too.
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const uiStyle = useApp((s) => s.uiStyle);
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const measure = () => {
      const cs = getComputedStyle(el);
      const px = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      setBox({ w: el.clientWidth - px, h: el.clientHeight - (parseFloat(cs.paddingTop) || 0) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sidebarOpen, uiStyle, mode]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: PageSize[] = [];
      for (let i = 1; i <= tab.pdf.numPages; i++) {
        const page = await tab.pdf.getPage(i);
        const vp = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
        out.push({ w: vp.width, h: vp.height });
      }
      if (!cancelled) setSizes(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [tab.pdf, rotation]);

  // Layout: rows of one or two pages.
  const rows = useMemo(() => {
    const r: number[][] = [];
    if (!tab.spread) sizes.forEach((_, i) => r.push([i]));
    else {
      r.push([0]);
      for (let i = 1; i < sizes.length; i += 2) r.push(i + 1 < sizes.length ? [i, i + 1] : [i]);
    }
    return r;
  }, [sizes, tab.spread]);

  const layout = useMemo(() => {
    let y = PAD;
    const pos: { top: number; row: number }[] = [];
    rows.forEach((row, ri) => {
      const h = Math.max(...row.map((i) => sizes[i].h)) * scale;
      row.forEach((i) => (pos[i] = { top: y, row: ri }));
      y += h + GAP;
    });
    return { pos, height: y + PAD - GAP };
  }, [rows, sizes, scale]);

  // Keep the reading position when zoom changes (but not on the very first layout).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || prevScale.current === scale) return;
    if (sizes.length && el.scrollTop > 0) {
      const ratio = scale / prevScale.current;
      el.scrollTop = (el.scrollTop + el.clientHeight / 2) * ratio - el.clientHeight / 2;
    }
    prevScale.current = scale;
  }, [scale, sizes.length]);

  // Each scroll request is applied once; a fresh viewer (tab switch) restores the tab's page instead.
  const handledSeq = useRef(scrollRequest?.seq ?? 0);
  const restored = useRef(false);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !layout.pos.length) return;
    if (!restored.current) {
      restored.current = true;
      if (tab.page > 0 && layout.pos[tab.page]) el.scrollTo({ top: layout.pos[tab.page].top - PAD / 2 });
    }
    if (!scrollRequest || scrollRequest.seq === handledSeq.current || !layout.pos[scrollRequest.page]) return;
    handledSeq.current = scrollRequest.seq;
    const top = layout.pos[scrollRequest.page].top + (scrollRequest.y ?? 0) * scale - (scrollRequest.y != null ? el.clientHeight / 3 : PAD / 2);
    el.scrollTo({ top: Math.max(0, top) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest?.seq, layout]);

  const [visible, setVisible] = useState<[number, number]>([0, 2]);
  const onScroll = () => {
    const el = scrollRef.current!;
    const top = el.scrollTop;
    const bottom = top + el.clientHeight;
    let first = -1;
    let last = 0;
    let current = tab.page;
    let best = Infinity;
    layout.pos.forEach((p, i) => {
      const h = sizes[i].h * scale;
      if (p.top + h >= top - el.clientHeight && p.top <= bottom + el.clientHeight) {
        if (first < 0) first = i;
        last = i;
      }
      const d = Math.abs(p.top + Math.min(h, el.clientHeight) / 2 - (top + el.clientHeight / 2));
      if (p.top <= bottom && p.top + h >= top && d < best) {
        best = d;
        current = i;
      }
    });
    setVisible([Math.max(0, first), last]);
    if (current !== tab.page) updateTab(tab.id, { page: current });
  };
  useEffect(onScroll, [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+wheel zoom
  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const z = Math.min(5, Math.max(0.1, scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      updateTab(tab.id, { zoom: z, fit: null });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scale, tab.id, updateTab]);

  return (
    <div className="viewer-scroll" ref={scrollRef} onScroll={onScroll} data-mode={mode}>
      <div className="viewer-content" style={{ height: layout.height, minWidth: "100%" }}>
        {rows.map((row) => (
          <div
            key={row.join("-")}
            className="viewer-row"
            style={{ top: layout.pos[row[0]].top, gap: GAP }}
          >
            {row.map((i) => (
              <PageView
                key={i}
                tab={tab}
                index={i}
                size={sizes[i]}
                scale={scale}
                rotation={rotation}
                active={i >= visible[0] && i <= visible[1]}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

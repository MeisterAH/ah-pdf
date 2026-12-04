import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../store/store";

// Liquid-glass refraction: the same idea as liquid-glass-react (an SVG displacement map applied as a
// backdrop filter, strongest at the rim), but as a single shared filter that any element can use via CSS.
function displacementMap(size = 128, rim = 0.22): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      // Distance to the nearest edge, 0 at the edge and 0.5 in the middle.
      const ex = Math.min(u, 1 - u);
      const ey = Math.min(v, 1 - v);
      const d = Math.min(ex, ey);
      let dx = 0;
      let dy = 0;
      if (d < rim) {
        const k = Math.pow(1 - d / rim, 2.2);
        // Pull samples from further inside, which magnifies and bends the backdrop at the rim like a lens.
        dx = ex < rim ? (u < 0.5 ? 1 : -1) * k * (1 - ex / rim) : 0;
        dy = ey < rim ? (v < 0.5 ? 1 : -1) * k * (1 - ey / rim) : 0;
      }
      const i = (y * size + x) * 4;
      img.data[i] = 128 + dx * 127;
      img.data[i + 1] = 128 + dy * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function GlassFilter() {
  const uiStyle = useApp((s) => s.uiStyle);
  const map = useMemo(() => (uiStyle === "glass" ? displacementMap() : ""), [uiStyle]);
  if (uiStyle !== "glass") return null;
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        <filter id="lg-refract" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
          <feImage href={map} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="0.06" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}

/**
 * Lets a specular highlight on a floating glass surface follow the pointer. The surface itself stays put.
 * No-op outside the glass style.
 */
export function useElastic<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const uiStyle = useApp((s) => s.uiStyle);
  useEffect(() => {
    const el = ref.current;
    if (!el || uiStyle !== "glass") return;
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        el.style.setProperty("--lx", `${px * 100}%`);
        el.style.setProperty("--ly", `${py * 100}%`);
      });
    };
    el.addEventListener("pointermove", move);
    return () => {
      el.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, [uiStyle]);
  return ref;
}

/** Sliding indicator for `.segmented` groups; place it as the first child. */
export function SegThumb({ dep }: { dep?: unknown }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; w: number; h: number; y: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  useLayoutEffect(() => {
    const thumb = ref.current;
    const parent = thumb?.parentElement;
    if (!parent) return;
    const measure = () => {
      const active = parent.querySelector<HTMLElement>(":scope > .is-active");
      if (!active) return setBox(null);
      setBox({ x: active.offsetLeft, y: active.offsetTop, w: active.offsetWidth, h: active.offsetHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    const mo = new MutationObserver(measure);
    mo.observe(parent, { subtree: true, attributes: true, attributeFilter: ["class"] });
    const t = setTimeout(() => setAnimate(true), 50);
    return () => {
      ro.disconnect();
      mo.disconnect();
      clearTimeout(t);
    };
  }, [dep]);
  return (
    <span
      ref={ref}
      className={`seg-thumb ${animate ? "is-animated" : ""}`}
      aria-hidden
      style={box ? { transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h, opacity: 1 } : { opacity: 0 }}
    />
  );
}

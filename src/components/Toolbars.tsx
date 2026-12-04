import { useEffect, useRef, useState } from "react";
import {
  MousePointer2, Highlighter, Underline, Strikethrough, PenLine, Square, Circle, MoveUpRight, Minus as LineIcon, StickyNote,
  Type, Image as ImageIcon, Signature, ZoomIn, ZoomOut, ChevronUp, ChevronDown, X, RotateCw, Columns2, Maximize2, MoveHorizontal,
  FileText, ExternalLink, Info, Check,
} from "lucide-react";
import { useApp, type DocTab, type Tool } from "../store/store";
import type { RGB } from "../engine/types";
import { bytesToDataUrl, imageSize, rgbCss, sameRgb } from "../util";
import { useElastic } from "./Glass";

export const COLORS: { name: string; rgb: RGB }[] = [
  { name: "Gelb", rgb: [0.98, 0.8, 0.2] },
  { name: "Grün", rgb: [0.2, 0.75, 0.45] },
  { name: "Blau", rgb: [0.21, 0.52, 0.89] },
  { name: "Rot", rgb: [0.88, 0.11, 0.14] },
  { name: "Violett", rgb: [0.57, 0.25, 0.75] },
  { name: "Schwarz", rgb: [0.1, 0.1, 0.12] },
];

const TOOLS: { id: Tool; label: string; icon: typeof Highlighter; key?: string }[] = [
  { id: "select", label: "Auswählen", icon: MousePointer2, key: "V" },
  { id: "highlight", label: "Markieren", icon: Highlighter, key: "H" },
  { id: "underline", label: "Unterstreichen", icon: Underline, key: "U" },
  { id: "strike", label: "Durchstreichen", icon: Strikethrough, key: "S" },
  { id: "ink", label: "Freihand", icon: PenLine, key: "P" },
  { id: "rect", label: "Rechteck", icon: Square, key: "R" },
  { id: "ellipse", label: "Ellipse", icon: Circle, key: "E" },
  { id: "arrow", label: "Pfeil", icon: MoveUpRight, key: "A" },
  { id: "line", label: "Linie", icon: LineIcon, key: "L" },
  { id: "note", label: "Notiz", icon: StickyNote, key: "N" },
  { id: "text", label: "Textfeld", icon: Type, key: "T" },
  { id: "image", label: "Bild", icon: ImageIcon, key: "I" },
  { id: "signature", label: "Unterschrift", icon: Signature, key: "G" },
];
export const TOOL_KEYS = Object.fromEntries(TOOLS.filter((t) => t.key).map((t) => [t.key!.toLowerCase(), t.id]));

export async function pickImage() {
  const [path] = await window.ah.openDialog({ title: "Bild einfügen", multi: false, imagesOnly: true });
  if (!path) return;
  const bytes = await window.ah.readRaw(path);
  const ext = path.split(".").pop()!.toLowerCase();
  const dataUrl = bytesToDataUrl(bytes, `image/${ext === "jpg" ? "jpeg" : ext}`);
  const { w, h } = await imageSize(dataUrl);
  useApp.getState().set({ placement: { kind: "image", dataUrl, bytes, aspect: w / h } });
  useApp.getState().toast("Klicke oder ziehe auf der Seite, um das Bild zu platzieren.");
}

export function selectTool(id: Tool) {
  const s = useApp.getState();
  if (id === "image") {
    s.set({ tool: "image" });
    pickImage();
    return;
  }
  if (id === "signature") {
    s.set({ tool: "signature", dialog: { type: "signature" } });
    return;
  }
  let color = s.color;
  if (id === "highlight" && !COLORS.slice(0, 3).some((c) => sameRgb(c.rgb, s.color))) color = COLORS[0].rgb;
  // Yellow text is unreadable on white paper; text boxes start in black.
  if (id === "text" && sameRgb(s.color, COLORS[0].rgb)) color = COLORS[5].rgb;
  s.set({ tool: id, placement: null, color });
}

export function ToolPalette() {
  const { tool, color, strokeWidth, fontSize, set } = useApp();
  const showStroke = ["ink", "rect", "ellipse", "arrow", "line"].includes(tool);
  const showFont = tool === "text";
  const ref = useElastic<HTMLDivElement>();
  return (
    <div className="tool-palette floating glass-elastic" ref={ref}>
      <div className="tool-group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`icon-btn ${tool === t.id ? "is-on" : ""}`}
            title={`${t.label}${t.key ? ` (${t.key})` : ""}`}
            onClick={() => selectTool(t.id)}
          >
            <t.icon size={17} />
          </button>
        ))}
      </div>
      <span className="v-sep" />
      <div className="tool-group swatches">
        {COLORS.map((c) => (
          <button
            key={c.name}
            className={`swatch-btn ${sameRgb(c.rgb, color) ? "is-on" : ""}`}
            title={c.name}
            style={{ ["--c" as string]: rgbCss(c.rgb) }}
            onClick={() => set({ color: c.rgb })}
          />
        ))}
      </div>
      {showStroke && (
        <>
          <span className="v-sep" />
          <div className="tool-group stroke">
            {[1, 2, 4, 6].map((w) => (
              <button key={w} className={`stroke-btn ${strokeWidth === w ? "is-on" : ""}`} title={`${w} pt`} onClick={() => set({ strokeWidth: w })}>
                <span style={{ height: Math.max(1.5, w * 0.9) }} />
              </button>
            ))}
          </div>
        </>
      )}
      {showFont && (
        <>
          <span className="v-sep" />
          <select className="select sm" value={fontSize} onChange={(e) => set({ fontSize: +e.target.value })} title="Schriftgröße">
            {[9, 10, 11, 12, 14, 16, 18, 24, 32].map((v) => (
              <option key={v} value={v}>
                {v} pt
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
}

export function EditPalette() {
  const ref = useElastic<HTMLDivElement>();
  return (
    <div className="tool-palette floating edit-palette glass-elastic" ref={ref}>
      <button className="btn sm" onClick={() => selectTool("text")} title="Neues Textfeld">
        <Type size={15} /> Text hinzufügen
      </button>
      <button className="btn sm" onClick={() => pickImage()}>
        <ImageIcon size={15} /> Bild
      </button>
      <button className="btn sm" onClick={() => useApp.getState().set({ dialog: { type: "signature" } })}>
        <Signature size={15} /> Unterschrift
      </button>
    </div>
  );
}

export function PlacementBar() {
  const placement = useApp((s) => s.placement);
  const set = useApp((s) => s.set);
  if (!placement) return null;
  return (
    <div className="placement-bar">
      <img src={placement.dataUrl} alt="" />
      <span>Klicke auf die Seite oder ziehe einen Rahmen auf, um {placement.kind === "signature" ? "die Unterschrift" : "das Bild"} zu platzieren.</span>
      <button className="btn sm" onClick={() => set({ placement: null, tool: "select" })}>
        Abbrechen
      </button>
    </div>
  );
}

export function Pager({ tab }: { tab: DocTab }) {
  const goToPage = useApp((s) => s.goToPage);
  const [pageInput, setPageInput] = useState(String(tab.page + 1));
  useEffect(() => setPageInput(String(tab.page + 1)), [tab.page]);
  return (
    <div className="pager group">
      <button className="icon-btn sm" title="Vorherige Seite (Bild ↑)" disabled={tab.page === 0} onClick={() => goToPage(tab.page - 1)}>
        <ChevronUp size={16} />
      </button>
      <input
        className="page-input"
        value={pageInput}
        aria-label="Seite"
        onChange={(e) => setPageInput(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            goToPage((parseInt(pageInput) || 1) - 1);
            (e.target as HTMLInputElement).blur();
          }
        }}
        onBlur={() => setPageInput(String(tab.page + 1))}
      />
      <span className="pager-total">/ {tab.pageCount}</span>
      <button className="icon-btn sm" title="Nächste Seite (Bild ↓)" disabled={tab.page >= tab.pageCount - 1} onClick={() => goToPage(tab.page + 1)}>
        <ChevronDown size={16} />
      </button>
    </div>
  );
}

export function ZoomControl({ tab }: { tab: DocTab }) {
  const { updateTab, mode, scale } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  const zoomTo = (z: number) => updateTab(tab.id, { zoom: Math.min(5, Math.max(0.1, z)), fit: null });
  const item = (icon: React.ReactNode, label: string, on: boolean, fn: () => void, accel = "", disabled = false) => (
    <button key={label} className={`menu-item ${on ? "is-checked" : ""}`} disabled={disabled} onClick={() => (fn(), setOpen(false))}>
      {icon ?? <span className="menu-icon-spacer" />}
      <span>{label}</span>
      {on ? <Check size={15} className="menu-check" /> : <kbd>{accel}</kbd>}
    </button>
  );
  return (
    <div className="zoom group menu-anchor" ref={ref}>
      <button className="icon-btn sm" title="Verkleinern (Strg+−)" onClick={() => zoomTo(scale / 1.2)}>
        <ZoomOut size={16} />
      </button>
      <button className={`zoom-value ${open ? "is-on" : ""}`} onClick={() => setOpen(!open)} title="Zoom">
        {Math.round(scale * 100)} %<ChevronDown size={13} />
      </button>
      <button className="icon-btn sm" title="Vergrößern (Strg++)" onClick={() => zoomTo(scale * 1.2)}>
        <ZoomIn size={16} />
      </button>
      {open && (
        <div className="popover menu zoom-menu">
          {item(<Maximize2 size={15} />, "Seite einpassen", tab.fit === "page", () => updateTab(tab.id, { fit: "page" }), "Strg+0")}
          {item(<MoveHorizontal size={15} />, "Breite einpassen", tab.fit === "width", () => updateTab(tab.id, { fit: "width" }), "Strg+9")}
          <div className="menu-sep" />
          {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((z) => item(null, `${z * 100} %`, !tab.fit && Math.abs(scale - z) < 0.005, () => zoomTo(z), z === 1 ? "Strg+1" : ""))}
          <div className="menu-sep" />
          {item(<Columns2 size={15} />, "Doppelseiten", tab.spread, () => updateTab(tab.id, { spread: !tab.spread }))}
          {item(<RotateCw size={15} />, "Ansicht drehen", false, () => updateTab(tab.id, { rotation: (tab.rotation + 90) % 360 }), "Strg+R", mode !== "view")}
        </div>
      )}
    </div>
  );
}

export function SearchBar({ tab }: { tab: DocTab }) {
  const { runSearch, stepSearch, set, updateTab } = useApp();
  const [q, setQ] = useState(tab.search.query);
  const inputRef = useRef<HTMLInputElement>(null);
  const elastic = useElastic<HTMLDivElement>();
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  useEffect(() => {
    const t = setTimeout(() => q !== tab.search.query && runSearch(q), 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = tab.search.hits.length;
  return (
    <div className="search-bar floating glass-elastic" ref={elastic}>
      <input
        ref={inputRef}
        className="search-input"
        placeholder="Im Dokument suchen"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (q !== tab.search.query) runSearch(q);
            else stepSearch(e.shiftKey ? -1 : 1);
          }
          if (e.key === "Escape") close();
        }}
      />
      <span className="muted search-count">{q.trim() ? (n ? `${tab.search.index + 1} von ${n}` : "Keine Treffer") : ""}</span>
      <button className="icon-btn sm" disabled={!n} onClick={() => stepSearch(-1)} title="Vorheriger (Umschalt+Enter)">
        <ChevronUp size={16} />
      </button>
      <button className="icon-btn sm" disabled={!n} onClick={() => stepSearch(1)} title="Nächster (Enter)">
        <ChevronDown size={16} />
      </button>
      <button className="icon-btn sm" onClick={close} title="Schließen (Esc)">
        <X size={15} />
      </button>
    </div>
  );
  function close() {
    set({ searchOpen: false });
    updateTab(tab.id, { search: { query: "", hits: [], index: 0 } });
  }
}

export function OfficeBanner({ tab }: { tab: DocTab }) {
  const [hidden, setHidden] = useState(false);
  if (tab.kind !== "office" || hidden || tab.path) return null;
  return (
    <div className="banner">
      <Info size={16} />
      <b>Zur Ansicht umgewandelt</b>
      <span className="banner-text">
        {tab.name} wurde mit LibreOffice umgewandelt. Annotieren und Bearbeiten sind verfügbar, sobald du es als PDF speicherst.
      </span>
      <span className="spacer" />
      <button className="btn sm flat" onClick={() => window.ah.openInLibreOffice(tab.sourcePath)}>
        <ExternalLink size={14} /> In LibreOffice bearbeiten
      </button>
      <button className="btn sm primary" onClick={() => useApp.getState().save(tab.id, true)}>
        <FileText size={14} /> Als PDF speichern
      </button>
      <button className="icon-btn sm" title="Ausblenden" onClick={() => setHidden(true)}>
        <X size={14} />
      </button>
    </div>
  );
}

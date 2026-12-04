import { useEffect, useRef, useState } from "react";
import { Trash2, MessageSquare, Check, X, Minus, Plus } from "lucide-react";
import { engine } from "../engine/client";
import type { AnnotInfo, FieldInfo, FontFamily, Point, Quad, Rect, RGB, TextBlock } from "../engine/types";
import { useApp, type DocTab } from "../store/store";
import { rgbCss } from "../util";

interface Props {
  tab: DocTab;
  index: number;
  scale: number;
  width: number;
  height: number;
}

type Draft =
  | { kind: "markup"; from: Point; to: Point; quads: Quad[] }
  | { kind: "ink"; points: Point[] }
  | { kind: "shape"; from: Point; to: Point }
  | { kind: "place"; from: Point; to: Point };

const MARKUP = { highlight: "Highlight", underline: "Underline", strike: "StrikeOut" } as const;

function norm(a: Point, b: Point): Rect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

export function PageOverlay({ tab, index, scale, width, height }: Props) {
  const mode = useApp((s) => s.mode);
  const tool = useApp((s) => s.tool);
  const color = useApp((s) => s.color);
  const strokeWidth = useApp((s) => s.strokeWidth);
  const fontSize = useApp((s) => s.fontSize);
  const placement = useApp((s) => s.placement);
  const apply = useApp((s) => s.apply);
  const set = useApp((s) => s.set);
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // A finished draft stays on screen until the page with the real annotation has been painted.
  const [pending, setPending] = useState<Draft | null>(null);
  const shown = draft ?? pending;
  const [selected, setSelected] = useState<number | null>(null);
  const [noteAt, setNoteAt] = useState<Point | null>(null);
  const [textBox, setTextBox] = useState<Rect | null>(null);
  const [blocks, setBlocks] = useState<TextBlock[]>([]);
  const [editing, setEditing] = useState<{ block: TextBlock; insert?: boolean } | null>(null);
  const [fields, setFields] = useState<FieldInfo[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const annots = tab.annots.filter((a) => a.page === index);

  useEffect(() => setSelected(null), [tab.version, mode]);
  useEffect(() => setEditing(null), [mode]);

  useEffect(() => {
    let alive = true;
    if (mode === "edit") engine.textBlocks(tab.id, index).then((b) => alive && setBlocks(b));
    else setBlocks([]);
    engine.fields(tab.id, index).then((f) => alive && setFields(f));
    return () => {
      alive = false;
    };
  }, [mode, tab.id, tab.version, index]);

  const toPt = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  };

  const drawing = mode === "annotate" && tool !== "select";
  const placing = !!placement && (mode === "annotate" || mode === "edit");

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const p = toPt(e);
    if (placing) {
      setDraft({ kind: "place", from: p, to: p });
    } else if (!drawing) {
      if (e.target !== ref.current) return;
      setSelected(null);
      // Clicking empty space in edit mode starts a new line of text there.
      if (mode === "edit") {
        setEditing({
          insert: true,
          block: {
            bbox: [p[0], p[1] - 9, Math.max(p[0] + 60, width / scale - 36), p[1] + 5], text: "", lines: [],
            fontSize: 12, family: "sans", fontName: "", bold: false, italic: false, color: [0, 0, 0],
          },
        });
      }
      return;
    } else if (tool in MARKUP) {
      setDraft({ kind: "markup", from: p, to: p, quads: [] });
    } else if (tool === "ink") {
      setDraft({ kind: "ink", points: [p] });
    } else if (["rect", "ellipse", "arrow", "line", "text"].includes(tool)) {
      setDraft({ kind: "shape", from: p, to: p });
    } else if (tool === "note") {
      setNoteAt(p);
      return;
    } else return;
    (e.target as Element).setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  const quadSeq = useRef(0);
  function onPointerMove(e: React.PointerEvent) {
    const p = toPt(e);
    if (placing) setHover(p);
    if (!draft) return;
    if (draft.kind === "ink") setDraft({ ...draft, points: [...draft.points, p] });
    else if (draft.kind === "markup") {
      const seq = ++quadSeq.current;
      setDraft({ ...draft, to: p });
      engine.highlightQuads(tab.id, index, draft.from, p).then((quads) => {
        if (seq === quadSeq.current) setDraft((d) => (d && d.kind === "markup" ? { ...d, quads } : d));
      });
    } else setDraft({ ...draft, to: p });
  }

  async function onPointerUp() {
    const d = draft;
    if (!d) return;
    setPending(d);
    setDraft(null);
    try {
      await commitDraft(d);
    } finally {
      setPending((cur) => (cur === d ? null : cur));
    }
  }

  async function commitDraft(d: Draft) {
    if (d.kind === "markup") {
      if (Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) < 2) return;
      await apply({ kind: "addAnnot", page: index, annot: { type: MARKUP[tool as keyof typeof MARKUP], from: d.from, to: d.to, color } });
    } else if (d.kind === "ink") {
      if (d.points.length < 2) return;
      await apply({ kind: "addAnnot", page: index, annot: { type: "Ink", paths: [d.points], color, width: strokeWidth } });
    } else if (d.kind === "shape") {
      const r = norm(d.from, d.to);
      const tiny = r[2] - r[0] < 4 && r[3] - r[1] < 4;
      if (tool === "text") {
        setTextBox(tiny ? [d.from[0], d.from[1], d.from[0] + 220, d.from[1] + fontSize * 2.2] : r);
        return;
      }
      if (tiny) return;
      if (tool === "rect" || tool === "ellipse")
        await apply({ kind: "addAnnot", page: index, annot: { type: tool === "rect" ? "Square" : "Circle", rect: r, color, width: strokeWidth } });
      else await apply({ kind: "addAnnot", page: index, annot: { type: "Line", a: d.from, b: d.to, color, width: strokeWidth, arrow: tool === "arrow" } });
    } else if (d.kind === "place" && placement) {
      let r = norm(d.from, d.to);
      if (r[2] - r[0] < 8) {
        const w = placement.kind === "signature" ? 180 : 220;
        const h = w / placement.aspect;
        r = [d.from[0] - w / 2, d.from[1] - h / 2, d.from[0] + w / 2, d.from[1] + h / 2];
      } else {
        r = [r[0], r[1], r[2], r[1] + (r[2] - r[0]) / placement.aspect];
      }
      const ok = await apply({ kind: "addImage", page: index, rect: r, image: placement.bytes });
      if (ok) set({ placement: null, tool: "select" });
    }
  }

  // Dragging a selected annotation to move it.
  const moveRef = useRef<{ start: Point; annot: AnnotInfo } | null>(null);
  const [moveDelta, setMoveDelta] = useState<Point>([0, 0]);
  function startMove(e: React.PointerEvent, a: AnnotInfo) {
    if (mode !== "annotate" || tool !== "select") return;
    e.stopPropagation();
    setSelected(a.index);
    if (["Highlight", "Underline", "StrikeOut", "Squiggly", "Ink", "Line"].includes(a.type)) return;
    moveRef.current = { start: toPt(e), annot: a };
    setMoveDelta([0, 0]);
    (e.target as Element).setPointerCapture(e.pointerId);
  }
  function onMove(e: React.PointerEvent) {
    if (!moveRef.current) return;
    const p = toPt(e);
    setMoveDelta([p[0] - moveRef.current.start[0], p[1] - moveRef.current.start[1]]);
  }
  async function endMove() {
    const m = moveRef.current;
    moveRef.current = null;
    if (!m || (Math.abs(moveDelta[0]) < 1 && Math.abs(moveDelta[1]) < 1)) return;
    const [dx, dy] = moveDelta;
    const [x0, y0, x1, y1] = m.annot.rect;
    await apply({ kind: "moveAnnot", page: index, index: m.annot.index, rect: [x0 + dx, y0 + dy, x1 + dx, y1 + dy] });
    setMoveDelta([0, 0]);
  }

  const sel = annots.find((a) => a.index === selected);
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        setSelected(null);
        apply({ kind: "deleteAnnot", page: index, index: sel.index });
      }
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, apply, index]);
  const s = (v: number) => v * scale;

  return (
    <div
      ref={ref}
      className={`page-overlay ${drawing || placing ? "is-drawing" : ""} ${mode === "edit" && !placing ? "is-edit" : ""} tool-${tool}`}
      style={{ width, height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
    >
      {/* Selectable annotation hit areas */}
      {mode === "annotate" &&
        annots.map((a) => {
          const isSel = a.index === selected;
          const [dx, dy] = isSel && moveRef.current ? moveDelta : [0, 0];
          return (
            <div
              key={a.index}
              className={`annot-hit ${isSel ? "is-selected" : ""} ${tool === "select" ? "is-interactive" : ""}`}
              style={{ left: s(a.rect[0] + dx), top: s(a.rect[1] + dy), width: s(a.rect[2] - a.rect[0]), height: s(a.rect[3] - a.rect[1]) }}
              onPointerDown={(e) => startMove(e, a)}
              onPointerMove={onMove}
              onPointerUp={endMove}
            />
          );
        })}

      {sel && mode === "annotate" && !moveRef.current && (
        <AnnotPopover annot={sel} scale={scale} onClose={() => setSelected(null)} />
      )}

      {/* Live drafts */}
      {shown?.kind === "markup" &&
        shown.quads.map((q, i) => (
          <div
            key={i}
            className={`draft-markup draft-${tool}`}
            style={{
              left: s(Math.min(q[0], q[4])), top: s(Math.min(q[1], q[3])),
              width: s(Math.max(q[2], q[6]) - Math.min(q[0], q[4])), height: s(Math.max(q[5], q[7]) - Math.min(q[1], q[3])),
              ["--c" as string]: rgbCss(color),
            }}
          />
        ))}
      {shown && (shown.kind === "ink" || shown.kind === "shape") && (
        <svg className="draft-svg" width={width} height={height}>
          <DraftShape draft={shown} tool={tool} color={color} width={strokeWidth} scale={scale} />
        </svg>
      )}
      {placing && (shown?.kind === "place" || hover) && (
        <PlacementGhost draft={shown?.kind === "place" ? shown : null} hover={hover} scale={scale} />
      )}

      {noteAt && (
        <InlineEditor
          rect={[noteAt[0], noteAt[1], noteAt[0] + 220, noteAt[1] + 90]}
          scale={scale}
          placeholder="Notiz schreiben …"
          onCancel={() => setNoteAt(null)}
          onCommit={async (text) => {
            if (text.trim()) await apply({ kind: "addAnnot", page: index, annot: { type: "Text", point: noteAt, contents: text, color } });
            setNoteAt(null);
          }}
        />
      )}
      {textBox && (
        <InlineEditor
          rect={textBox}
          scale={scale}
          fontSize={fontSize}
          color={color}
          placeholder="Text eingeben …"
          onCancel={() => setTextBox(null)}
          onCommit={async (text) => {
            const r = textBox;
            if (text.trim()) {
              const lines = text.split("\n").length;
              const h = Math.max(r[3] - r[1], lines * fontSize * 1.35 + 6);
              await apply({ kind: "addAnnot", page: index, annot: { type: "FreeText", rect: [r[0], r[1], r[2], r[1] + h], contents: text, fontSize, color } });
            }
            setTextBox(null);
          }}
        />
      )}

      {/* Edit-text mode */}
      {mode === "edit" &&
        !placing &&
        blocks.map((b, i) =>
          editing?.block === b ? null : (
            <div
              key={i}
              className="text-block"
              style={{ left: s(b.bbox[0]) - 3, top: s(b.bbox[1]) - 2, width: s(b.bbox[2] - b.bbox[0]) + 6, height: s(b.bbox[3] - b.bbox[1]) + 4 }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setEditing({ block: b });
              }}
            />
          ),
        )}
      {editing && (
        <TextBlockEditor key={editing.block.bbox.join()} block={editing.block} insert={editing.insert} scale={scale} page={index} onDone={() => setEditing(null)} />
      )}

      {/* Form fields */}
      {fields.map((f) => (
        <FormField key={f.index} field={f} scale={scale} page={index} />
      ))}
    </div>
  );
}

function DraftShape({ draft, tool, color, width, scale }: { draft: Draft; tool: string; color: RGB; width: number; scale: number }) {
  const stroke = rgbCss(color);
  const sw = Math.max(1, width * scale);
  if (draft.kind === "ink")
    return <polyline points={draft.points.map((p) => `${p[0] * scale},${p[1] * scale}`).join(" ")} fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
  if (draft.kind !== "shape") return null;
  const [x0, y0, x1, y1] = norm(draft.from, draft.to).map((v) => v * scale);
  if (tool === "rect" || tool === "text")
    return <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" stroke={tool === "text" ? "var(--accent)" : stroke} strokeWidth={tool === "text" ? 1 : sw} strokeDasharray={tool === "text" ? "4 3" : undefined} />;
  if (tool === "ellipse") return <ellipse cx={(x0 + x1) / 2} cy={(y0 + y1) / 2} rx={(x1 - x0) / 2} ry={(y1 - y0) / 2} fill="none" stroke={stroke} strokeWidth={sw} />;
  const [ax, ay, bx, by] = [draft.from[0] * scale, draft.from[1] * scale, draft.to[0] * scale, draft.to[1] * scale];
  const ang = Math.atan2(by - ay, bx - ax);
  const head = 10 + sw * 2;
  return (
    <g stroke={stroke} strokeWidth={sw} fill={stroke} strokeLinecap="round">
      <line x1={ax} y1={ay} x2={bx} y2={by} />
      {tool === "arrow" && (
        <polygon
          points={`${bx},${by} ${bx - head * Math.cos(ang - 0.4)},${by - head * Math.sin(ang - 0.4)} ${bx - head * Math.cos(ang + 0.4)},${by - head * Math.sin(ang + 0.4)}`}
        />
      )}
    </g>
  );
}

function PlacementGhost({ draft, hover, scale }: { draft: { from: Point; to: Point } | null; hover: Point | null; scale: number }) {
  const placement = useApp((s) => s.placement)!;
  let r: Rect;
  if (draft && Math.abs(draft.to[0] - draft.from[0]) > 8) {
    const n = norm(draft.from, draft.to);
    r = [n[0], n[1], n[2], n[1] + (n[2] - n[0]) / placement.aspect];
  } else {
    const c = draft?.from ?? hover!;
    const w = placement.kind === "signature" ? 180 : 220;
    const h = w / placement.aspect;
    r = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2];
  }
  return (
    <img
      className="placement-ghost"
      src={placement.dataUrl}
      style={{ left: r[0] * scale, top: r[1] * scale, width: (r[2] - r[0]) * scale, height: (r[3] - r[1]) * scale }}
      alt=""
    />
  );
}

function InlineEditor(props: {
  rect: Rect;
  scale: number;
  fontSize?: number;
  color?: RGB;
  initial?: string;
  placeholder?: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(props.initial ?? "");
  const { rect, scale } = props;
  return (
    <div
      className="inline-editor"
      style={{ left: rect[0] * scale, top: rect[1] * scale, width: Math.max(160, (rect[2] - rect[0]) * scale) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <textarea
        autoFocus
        value={text}
        placeholder={props.placeholder}
        style={{
          fontSize: (props.fontSize ?? 13) * scale,
          color: props.color ? rgbCss(props.color) : undefined,
          minHeight: Math.max(40, (rect[3] - rect[1]) * scale),
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onCancel();
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) props.onCommit(text);
        }}
      />
      <div className="inline-editor-actions">
        <span className="hint">Strg+Enter</span>
        <button className="icon-btn sm" title="Abbrechen" onClick={props.onCancel}>
          <X size={14} />
        </button>
        <button className="icon-btn sm primary" title="Übernehmen" onClick={() => props.onCommit(text)}>
          <Check size={14} />
        </button>
      </div>
    </div>
  );
}

/** CSS font stack that approximates a PDF font name like "ABCDEF+TimesNewRomanPS-BoldMT". */
function cssFont(block: TextBlock, family: FontFamily | "original") {
  const generic = { serif: "'Liberation Serif', 'Times New Roman', serif", sans: "'Liberation Sans', Arial, sans-serif", mono: "'Liberation Mono', monospace" };
  if (family !== "original") return generic[family];
  const name = block.fontName.replace(/[-,].*$/, "").replace(/(PSMT|PS|MT)$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
  return name ? `'${name}', ${generic[block.family]}` : generic[block.family];
}

function TextBlockEditor(props: { block: TextBlock; insert?: boolean; scale: number; page: number; onDone: () => void }) {
  const { block, insert, scale, page, onDone } = props;
  const apply = useApp((s) => s.apply);
  const [text, setText] = useState(block.text);
  const [size, setSize] = useState(block.fontSize);
  const [bold, setBold] = useState(block.bold);
  const [italic, setItalic] = useState(block.italic);
  const [family, setFamily] = useState<FontFamily | "original">(block.fontName ? "original" : block.family);
  // While the edit is applied the editor stays visible (read-only) so the old text never flashes back.
  const [saving, setSaving] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // After the click that opened us has finished, or its mousedown would move focus back to the page.
    const raf = requestAnimationFrame(() => {
      taRef.current?.focus();
      taRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  const [x0, y0, x1, y1] = block.bbox;
  const color = rgbCss(block.color);

  async function commit() {
    if (saving) return;
    const unchanged = text === block.text && size === block.fontSize && bold === block.bold && italic === block.italic && family === (block.fontName ? "original" : block.family);
    if (unchanged || (insert && !text.trim())) return onDone();
    setSaving(true);
    // Closest installed font, in case the embedded subset lacks a glyph or the style changed.
    const match = family === "original" && block.fontName ? await window.ah.matchFont(block.fontName, bold, italic).catch(() => null) : null;
    await apply({
      kind: "replaceText", page, rect: block.bbox, text, fontSize: size, family, bold, italic, color: block.color, insert,
      fontFile: match?.bytes,
    });
    onDone();
  }

  return (
    <div className={`text-edit ${saving ? "is-saving" : ""}`} style={{ left: x0 * scale - 6, top: y0 * scale - 6 }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="text-edit-bar">
        <select value={family} onChange={(e) => setFamily(e.target.value as FontFamily | "original")} title="Schrift">
          {block.fontName && <option value="original">{block.fontName}</option>}
          <option value="serif">Serif</option>
          <option value="sans">Sans</option>
          <option value="mono">Mono</option>
        </select>
        <div className="stepper">
          <button className="icon-btn sm" onClick={() => setSize((v) => Math.max(4, Math.round((v - 0.5) * 2) / 2))} title="Kleiner">
            <Minus size={13} />
          </button>
          <span>{size} pt</span>
          <button className="icon-btn sm" onClick={() => setSize((v) => Math.round((v + 0.5) * 2) / 2)} title="Größer">
            <Plus size={13} />
          </button>
        </div>
        <button className={`icon-btn sm ${bold ? "is-on" : ""}`} onClick={() => setBold(!bold)} title="Fett">
          <b>B</b>
        </button>
        <button className={`icon-btn sm ${italic ? "is-on" : ""}`} onClick={() => setItalic(!italic)} title="Kursiv">
          <i>I</i>
        </button>
        <span className="sep" />
        <button className="btn sm" onClick={onDone} disabled={saving}>Abbrechen</button>
        <button className="btn sm primary" onClick={commit} disabled={saving}>Übernehmen</button>
      </div>
      <textarea
        ref={taRef}
        value={text}
        readOnly={saving}
        spellCheck={false}
        placeholder={insert ? "Text eingeben …" : undefined}
        style={{
          width: insert ? Math.max(240, Math.min(420, (x1 - x0) * scale)) : Math.max(120, (x1 - x0) * scale) + 24,
          minHeight: (y1 - y0) * scale + 12,
          fontSize: size * scale,
          lineHeight: 1.2,
          fontFamily: cssFont(block, family),
          fontWeight: bold ? 700 : 400,
          fontStyle: italic ? "italic" : "normal",
          color,
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commit();
        }}
      />
    </div>
  );
}

function FormField({ field, scale, page }: { field: FieldInfo; scale: number; page: number }) {
  const apply = useApp((s) => s.apply);
  const [value, setValue] = useState(field.value);
  useEffect(() => setValue(field.value), [field.value]);
  const [x0, y0, x1, y1] = field.rect;
  const style = { left: x0 * scale, top: y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale, fontSize: Math.min(14, (y1 - y0) * 0.65) * scale };
  if (field.readOnly || field.type === "signature" || field.type === "button") return null;
  const commit = (v: string | boolean) => apply({ kind: "setField", page, index: field.index, value: v });
  if (field.type === "checkbox" || field.type === "radiobutton") {
    const on = value !== "Off" && value !== "";
    return (
      <button
        className={`form-field form-check ${on ? "is-on" : ""}`}
        style={style}
        title={field.name}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => commit(!on)}
      />
    );
  }
  if (field.type === "combobox" || field.type === "listbox")
    return (
      <select className="form-field" style={style} value={value} title={field.name} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => commit(e.target.value)}>
        {field.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  const Tag = field.multiline ? "textarea" : "input";
  return (
    <Tag
      className="form-field"
      style={style}
      value={value}
      title={field.name}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValue(e.target.value)}
      onBlur={() => value !== field.value && commit(value)}
    />
  );
}

function AnnotPopover({ annot, scale, onClose }: { annot: AnnotInfo; scale: number; onClose: () => void }) {
  const apply = useApp((s) => s.apply);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(annot.contents);
  const labels: Record<string, string> = {
    Highlight: "Markierung", Underline: "Unterstreichung", StrikeOut: "Durchstreichung", Ink: "Freihand", Square: "Rechteck",
    Circle: "Ellipse", Line: "Linie", Text: "Notiz", FreeText: "Textfeld", Stamp: "Bild", Squiggly: "Wellenlinie",
  };
  return (
    <div
      className="popover annot-popover"
      style={{ left: annot.rect[0] * scale, top: annot.rect[3] * scale + 8 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {editing ? (
        <div className="annot-comment-edit">
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Kommentar …" />
          <div className="row end">
            <button className="btn sm" onClick={() => setEditing(false)}>Abbrechen</button>
            <button
              className="btn sm primary"
              onClick={async () => {
                setEditing(false);
                await apply({ kind: "setAnnotContents", page: annot.page, index: annot.index, contents: text });
              }}
            >
              Speichern
            </button>
          </div>
        </div>
      ) : (
        <div className="row">
          <span className="swatch" style={{ background: annot.color ? rgbCss(annot.color) : "transparent" }} />
          <span className="popover-label">{labels[annot.type] ?? annot.type}</span>
          <button className="icon-btn sm" title="Kommentar" onClick={() => setEditing(true)}>
            <MessageSquare size={15} />
          </button>
          <button
            className="icon-btn sm danger"
            title="Löschen (Entf)"
            onClick={async () => {
              onClose();
              await apply({ kind: "deleteAnnot", page: annot.page, index: annot.index });
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

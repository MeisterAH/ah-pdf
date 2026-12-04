import { useEffect, useRef, useState } from "react";
import { X, PenLine, Type, Upload, Eraser, Trash2, Lock, Minus, Plus, FilePlus2, Files, ArrowUp, ArrowDown } from "lucide-react";
import { engine } from "../engine/client";
import type { SavedSignature } from "../global";
import { useApp } from "../store/store";
import { bytesToDataUrl, dataUrlToBytes, formatBytes, imageSize } from "../util";
import { SegThumb } from "./Glass";

function Dialog(props: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`dialog ${props.className ?? ""}`} role="dialog" aria-label={props.title} style={{ width: props.width }}>
        <div className="dialog-head">
          <h3>{props.title}</h3>
          <button className="icon-btn sm round" title="Schließen" onClick={props.onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="dialog-body">{props.children}</div>
        {props.footer && <div className="dialog-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  const set = useApp((s) => s.set);
  const close = () => set({ dialog: null, ...(dialog?.type === "signature" ? { tool: "select" as const } : {}) });
  if (!dialog) return null;
  switch (dialog.type) {
    case "signature":
      return <SignatureDialog onClose={close} />;
    case "password":
      return <PasswordDialog onClose={close} />;
    case "unsaved":
      return <UnsavedDialog onClose={close} />;
    case "about":
      return (
        <Dialog title="Über AH PDF" onClose={close} width={400}>
          <div className="about">
            <img src="./icon.svg" alt="" width={64} height={64} />
            <h2>AH PDF</h2>
            <p className="muted">Version 0.1.0</p>
            <p>Ein schlanker PDF-Viewer und -Editor für GNOME. Rendering mit pdf.js, Bearbeitung mit MuPDF, Office-Formate über LibreOffice.</p>
            <p className="muted small">Lizenz: AGPL-3.0-or-later</p>
          </div>
        </Dialog>
      );
    case "shortcuts":
      return <ShortcutsDialog onClose={close} />;
    case "properties":
      return <PropertiesDialog onClose={close} />;
    case "new":
      return <NewDocDialog onClose={close} />;
  }
}

/* ---------------- New document ---------------- */

const PAPER = [
  { id: "A4", w: 595.28, h: 841.89 },
  { id: "A5", w: 419.53, h: 595.28 },
  { id: "A3", w: 841.89, h: 1190.55 },
  { id: "Letter", w: 612, h: 792 },
];

function NewDocDialog({ onClose }: { onClose: () => void }) {
  const newDocument = useApp((s) => s.newDocument);
  const [source, setSource] = useState<"blank" | "files">("blank");
  const [paper, setPaper] = useState("A4");
  const [landscape, setLandscape] = useState(false);
  const [pages, setPages] = useState(1);
  const [files, setFiles] = useState<string[]>([]);
  const p = PAPER.find((x) => x.id === paper)!;
  const [w, h] = landscape ? [p.h, p.w] : [p.w, p.h];

  async function addFiles() {
    const picked = await window.ah.openDialog({ title: "Dateien für das neue PDF" });
    setFiles((f) => [...f, ...picked]);
  }
  const move = (i: number, d: number) =>
    setFiles((f) => {
      const next = [...f];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  const create = () => (source === "blank" ? newDocument({ width: w, height: h, pages }) : files.length && newDocument({ files }));

  return (
    <Dialog
      title="Neues PDF"
      onClose={onClose}
      width={460}
      className="new-doc"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={source === "files" && !files.length} onClick={create}>
            Erstellen
          </button>
        </>
      }
    >
      <div className="segmented">
        <SegThumb dep={source} />
        <button className={source === "blank" ? "is-active" : ""} onClick={() => setSource("blank")}>
          <FilePlus2 size={14} /> Leer
        </button>
        <button className={source === "files" ? "is-active" : ""} onClick={() => setSource("files")}>
          <Files size={14} /> Aus Dateien
        </button>
      </div>

      {source === "blank" ? (
        <div className="new-doc-blank">
          <div className="paper-row">
            {PAPER.map((x) => {
              const [pw, ph] = landscape ? [x.h, x.w] : [x.w, x.h];
              const k = 46 / PAPER[2].h;
              return (
                <button key={x.id} className={`paper ${paper === x.id ? "is-active" : ""}`} onClick={() => setPaper(x.id)}>
                  <span className="paper-shape" style={{ width: Math.max(14, pw * k * 1.4), height: Math.max(14, ph * k * 1.4) }} />
                  <span>{x.id}</span>
                </button>
              );
            })}
          </div>
          <div className="field-row">
            <span>Ausrichtung</span>
            <div className="segmented sm">
              <SegThumb dep={landscape} />
              <button className={!landscape ? "is-active" : ""} onClick={() => setLandscape(false)}>
                Hochformat
              </button>
              <button className={landscape ? "is-active" : ""} onClick={() => setLandscape(true)}>
                Querformat
              </button>
            </div>
          </div>
          <div className="field-row">
            <span>Seiten</span>
            <div className="stepper">
              <button className="icon-btn sm" title="Weniger" onClick={() => setPages((n) => Math.max(1, n - 1))}>
                <Minus size={13} />
              </button>
              <span>{pages}</span>
              <button className="icon-btn sm" title="Mehr" onClick={() => setPages((n) => Math.min(200, n + 1))}>
                <Plus size={13} />
              </button>
            </div>
          </div>
          <p className="muted small">
            {Math.round((w / 72) * 25.4)} × {Math.round((h / 72) * 25.4)} mm · Danach einfach auf die Seite klicken und schreiben.
          </p>
        </div>
      ) : (
        <div className="new-doc-files">
          {files.length ? (
            <ol className="file-list">
              {files.map((f, i) => (
                <li key={`${f}-${i}`}>
                  <span className="file-name" title={f}>
                    {f.split("/").pop()}
                  </span>
                  <button className="icon-btn sm" title="Nach oben" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={13} />
                  </button>
                  <button className="icon-btn sm" title="Nach unten" disabled={i === files.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={13} />
                  </button>
                  <button className="icon-btn sm" title="Entfernen" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted small">PDFs, Bilder und Office-Dokumente werden in der gewählten Reihenfolge zu einem PDF zusammengefügt.</p>
          )}
          <button className="btn" onClick={addFiles}>
            <Plus size={14} /> Dateien hinzufügen …
          </button>
        </div>
      )}
    </Dialog>
  );
}

/* ---------------- Signature ---------------- */

const INKS = [
  { name: "Schwarz", css: "#1c1c21" },
  { name: "Blau", css: "#1d3fa8" },
  { name: "Rot", css: "#b3261e" },
];
const THICK = [1.6, 2.6, 4];
const SIG_FONTS = [
  { name: "Dancing Script", css: "'Dancing Script', cursive" },
  { name: "Caveat", css: "'Caveat', cursive" },
  { name: "Z003", css: "'Z003', cursive" },
];

function trimCanvas(src: HTMLCanvasElement): HTMLCanvasElement | null {
  const ctx = src.getContext("2d")!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = 8;
  const out = document.createElement("canvas");
  out.width = x1 - x0 + pad * 2;
  out.height = y1 - y0 + pad * 2;
  out.getContext("2d")!.drawImage(src, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function SignatureDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [ink, setInk] = useState(INKS[0].css);
  const [thick, setThick] = useState(THICK[1]);
  const [typed, setTyped] = useState("");
  const [font, setFont] = useState(SIG_FONTS[0].css);
  const [upload, setUpload] = useState<string | null>(null);
  const [save, setSave] = useState(true);
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [hasInk, setHasInk] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ pts: [number, number][]; ink: string; w: number }[]>([]);
  const set = useApp((s) => s.set);

  useEffect(() => {
    window.ah.signatures().then(setSaved);
    window.ah.userName().then((n) => setTyped((t) => t || n.charAt(0).toUpperCase() + n.slice(1)));
  }, []);

  const redraw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes.current) {
      ctx.strokeStyle = s.ink;
      ctx.lineWidth = s.w * 2;
      ctx.beginPath();
      const p = s.pts;
      ctx.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      if (p.length > 1) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      else ctx.lineTo(p[0][0] + 0.1, p[0][1]);
      ctx.stroke();
    }
  };
  useEffect(() => {
    // Recolor existing strokes when ink or thickness changes, like most signature pads.
    strokes.current.forEach((s) => ((s.ink = ink), (s.w = thick)));
    redraw();
  }, [ink, thick]);

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * canvasRef.current!.width, ((e.clientY - r.top) / r.height) * canvasRef.current!.height];
  };

  function render(): { dataUrl: string; w: number; h: number } | null {
    let canvas: HTMLCanvasElement | null = null;
    if (tab === "draw") canvas = canvasRef.current && trimCanvas(canvasRef.current);
    if (tab === "type" && typed.trim()) {
      const c = document.createElement("canvas");
      c.width = 1400;
      c.height = 300;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = ink;
      ctx.font = `120px ${font}`;
      ctx.textBaseline = "middle";
      ctx.fillText(typed.trim(), 20, 150);
      canvas = trimCanvas(c);
    }
    if (tab === "upload" && upload) return null;
    if (!canvas) return null;
    return { dataUrl: canvas.toDataURL("image/png"), w: canvas.width, h: canvas.height };
  }

  async function place(sig: { dataUrl: string; w: number; h: number }) {
    set({
      dialog: null,
      tool: "signature",
      placement: { kind: "signature", dataUrl: sig.dataUrl, bytes: dataUrlToBytes(sig.dataUrl), aspect: sig.w / sig.h },
    });
    useApp.getState().toast("Klicke auf die Seite, um die Unterschrift zu platzieren.");
  }

  async function insert() {
    let sig = render();
    if (tab === "upload" && upload) {
      const { w, h } = await imageSize(upload);
      sig = { dataUrl: upload, w, h };
    }
    if (!sig) return;
    if (save) {
      const list = [{ id: crypto.randomUUID(), dataUrl: sig.dataUrl, width: sig.w, height: sig.h }, ...saved].slice(0, 8);
      await window.ah.saveSignatures(list);
    }
    place(sig);
  }

  async function pickUpload() {
    const [path] = await window.ah.openDialog({ title: "Unterschrift hochladen", multi: false, imagesOnly: true });
    if (!path) return;
    const bytes = await window.ah.readRaw(path);
    const ext = path.split(".").pop()!.toLowerCase();
    setUpload(bytesToDataUrl(bytes, `image/${ext === "jpg" ? "jpeg" : ext}`));
  }

  const canInsert = (tab === "draw" && hasInk) || (tab === "type" && typed.trim()) || (tab === "upload" && upload);

  return (
    <Dialog
      title="Unterschrift hinzufügen"
      onClose={onClose}
      width={520}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!canInsert} onClick={insert}>
            Unterschrift einfügen
          </button>
        </>
      }
    >
      {saved.length > 0 && (
        <div className="saved-sigs">
          <span className="label muted">Gespeichert</span>
          <div className="saved-sig-list">
            {saved.map((s) => (
              <div key={s.id} className="saved-sig" role="button" tabIndex={0} title="Diese Unterschrift verwenden" onClick={() => place({ dataUrl: s.dataUrl, w: s.width, h: s.height })}>
                <img src={s.dataUrl} alt="" />
                <button
                  className="icon-btn sm"
                  title="Löschen"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const list = saved.filter((x) => x.id !== s.id);
                    setSaved(list);
                    await window.ah.saveSignatures(list);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="segmented full">
        <SegThumb dep={tab} />
        <button className={tab === "draw" ? "is-active" : ""} onClick={() => setTab("draw")}>
          <PenLine size={14} /> Zeichnen
        </button>
        <button className={tab === "type" ? "is-active" : ""} onClick={() => setTab("type")}>
          <Type size={14} /> Tippen
        </button>
        <button className={tab === "upload" ? "is-active" : ""} onClick={() => setTab("upload")}>
          <Upload size={14} /> Hochladen
        </button>
      </div>

      {tab === "draw" && (
        <div className="sig-pad">
          <canvas
            ref={canvasRef}
            width={960}
            height={300}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture(e.pointerId);
              strokes.current.push({ pts: [pos(e)], ink, w: thick });
              setHasInk(true);
              redraw();
            }}
            onPointerMove={(e) => {
              if (!(e.buttons & 1)) return;
              strokes.current[strokes.current.length - 1]?.pts.push(pos(e));
              redraw();
            }}
          />
          <span className="sig-x">×</span>
          <span className="sig-line" />
          <span className="sig-hint">Unterschreibe über der Linie mit Maus, Touchpad oder Stift</span>
          <button
            className="btn sm sig-clear"
            onClick={() => {
              strokes.current = [];
              setHasInk(false);
              redraw();
            }}
          >
            <Eraser size={14} /> Leeren
          </button>
        </div>
      )}
      {tab === "type" && (
        <div className="sig-type">
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Dein Name" autoFocus />
          <div className="sig-fonts">
            {SIG_FONTS.map((f) => (
              <button key={f.name} className={`sig-font ${font === f.css ? "is-on" : ""}`} style={{ fontFamily: f.css, color: ink }} onClick={() => setFont(f.css)}>
                {typed || "Unterschrift"}
              </button>
            ))}
          </div>
        </div>
      )}
      {tab === "upload" && (
        <div className="sig-upload" role="button" tabIndex={0} onClick={pickUpload}>
          {upload ? <img src={upload} alt="" /> : (
            <>
              <Upload size={22} />
              <span>Bild auswählen (PNG mit transparentem Hintergrund empfohlen)</span>
            </>
          )}
        </div>
      )}

      {tab !== "upload" && (
        <div className="sig-options">
          <span className="muted">Tinte</span>
          {INKS.map((i) => (
            <button key={i.css} className={`swatch-btn ${ink === i.css ? "is-on" : ""}`} title={i.name} style={{ ["--c" as string]: i.css }} onClick={() => setInk(i.css)} />
          ))}
          {tab === "draw" && (
            <>
              <span className="v-sep" />
              <span className="muted">Stärke</span>
              <div className="segmented sm">
                <SegThumb dep={thick} />
                {THICK.map((t) => (
                  <button key={t} className={thick === t ? "is-active" : ""} onClick={() => setThick(t)} title={`${t}`}>
                    <span className="dot" style={{ width: t * 2.4, height: t * 2.4 }} />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
        <span>In meinen Unterschriften speichern</span>
      </label>
    </Dialog>
  );
}

/* ---------------- Password ---------------- */

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const dialog = useApp((s) => s.dialog) as Extract<ReturnType<typeof useApp.getState>["dialog"], { type: "password" }>;
  const openFile = useApp((s) => s.openFile);
  const [pw, setPw] = useState("");
  return (
    <Dialog
      title="Passwortgeschütztes Dokument"
      onClose={onClose}
      width={420}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!pw} onClick={() => openFile(dialog.file, pw)}>
            Entsperren
          </button>
        </>
      }
    >
      <div className="pw">
        <Lock size={20} />
        <p>
          „{dialog.file.name}“ ist verschlüsselt. Gib das Passwort ein, um es zu öffnen.
        </p>
      </div>
      <input
        className={`input ${dialog.retry ? "is-error" : ""}`}
        type="password"
        autoFocus
        value={pw}
        placeholder="Passwort"
        onChange={(e) => setPw(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && pw && openFile(dialog.file, pw)}
      />
      {dialog.retry && <p className="error-text">Falsches Passwort. Bitte erneut versuchen.</p>}
    </Dialog>
  );
}

/* ---------------- Unsaved changes ---------------- */

function UnsavedDialog({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const d = s.dialog as Extract<typeof s.dialog, { type: "unsaved" }>;
  const names = d.ids.map((id) => s.tabs.find((t) => t.id === id)?.name).filter(Boolean);
  async function finish(saveFirst: boolean) {
    for (const id of d.ids) {
      if (saveFirst && !(await useApp.getState().save(id))) return;
    }
    s.set({ dialog: null });
    if (d.then === "quit") window.ah.forceClose();
    else for (const id of d.ids) await useApp.getState().closeTab(id, true);
  }
  return (
    <Dialog
      title="Änderungen speichern?"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="btn danger-text" onClick={() => finish(false)}>
            Verwerfen
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={() => finish(true)}>
            Speichern
          </button>
        </>
      }
    >
      <p>
        {names.length === 1 ? (
          <>
            „{names[0]}“ hat ungespeicherte Änderungen.
          </>
        ) : (
          <>{names.length} Dokumente haben ungespeicherte Änderungen.</>
        )}{" "}
        Wenn du nicht speicherst, gehen sie verloren.
      </p>
    </Dialog>
  );
}

/* ---------------- Shortcuts ---------------- */

const SHORTCUTS: [string, [string, string][]][] = [
  ["Allgemein", [["Strg+N", "Neues PDF"], ["Strg+O", "Öffnen"], ["Strg+S", "Speichern"], ["Strg+Umschalt+S", "Speichern unter"], ["Strg+P", "Drucken"], ["Strg+W", "Tab schließen"], ["Strg+Tab", "Nächster Tab"], ["Strg+Z / Strg+Umschalt+Z", "Rückgängig / Wiederholen"]]],
  ["Ansicht", [["Strg+F", "Suchen"], ["Strg++ / Strg+−", "Zoom"], ["Strg+0", "Seite einpassen"], ["Strg+9", "Breite einpassen"], ["Strg+1", "100 %"], ["Strg+R", "Ansicht drehen"], ["F9", "Seitenleiste"], ["F5", "Präsentation"], ["Bild ↑ / Bild ↓", "Seite zurück / vor"]]],
  ["Modi", [["Strg+1 … 4", "Ansehen, Annotieren, Bearbeiten, Seiten (mit Alt)"]]],
  ["Werkzeuge (Annotieren)", [["V", "Auswählen"], ["H", "Markieren"], ["U", "Unterstreichen"], ["S", "Durchstreichen"], ["P", "Freihand"], ["R / E", "Rechteck / Ellipse"], ["A / L", "Pfeil / Linie"], ["N", "Notiz"], ["T", "Textfeld"], ["I", "Bild"], ["G", "Unterschrift"], ["Entf", "Auswahl löschen"]]],
];

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Tastenkürzel" onClose={onClose} width={620} className="shortcuts">
      <div className="shortcut-cols">
        {SHORTCUTS.map(([group, items]) => (
          <section key={group}>
            <h4>{group}</h4>
            {items.map(([k, label]) => (
              <div key={k} className="shortcut-row">
                <span>{label}</span>
                <kbd>{k}</kbd>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/* ---------------- Properties ---------------- */

function PropertiesDialog({ onClose }: { onClose: () => void }) {
  const tab = useApp((s) => s.active())!;
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [size, setSize] = useState(0);
  useEffect(() => {
    engine.metadata(tab.id).then(setMeta);
    engine.save(tab.id).then((b) => setSize(b.length));
  }, [tab.id]);
  const fmtDate = (v?: string) => {
    const m = v?.match(/D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)).toLocaleString("de-DE") : v || "—";
  };
  const rows: [string, string][] = [
    ["Datei", tab.sourcePath],
    ["Titel", meta["info:Title"] || "—"],
    ["Autor", meta["info:Author"] || "—"],
    ["Thema", meta["info:Subject"] || "—"],
    ["Erstellt mit", meta["info:Creator"] || "—"],
    ["PDF-Erzeuger", meta["info:Producer"] || "—"],
    ["Erstellt", fmtDate(meta["info:CreationDate"])],
    ["Geändert", fmtDate(meta["info:ModDate"])],
    ["Format", meta["format"] || "—"],
    ["Verschlüsselung", meta["encryption"] || "Keine"],
    ["Seiten", String(tab.pageCount)],
    ["Größe", size ? formatBytes(size) : "…"],
  ];
  return (
    <Dialog title="Dokumenteigenschaften" onClose={onClose} width={520}>
      <dl className="props">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd title={v}>{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

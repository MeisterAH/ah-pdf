import { useEffect, useState } from "react";
import { RotateCcw, RotateCw, FileOutput, FilePlus2, Scissors, Trash2, X, Image as ImageIcon, FilePlus } from "lucide-react";
import { engine } from "../engine/client";
import { useApp, type DocTab } from "../store/store";
import { useInView, useThumb } from "./Sidebar";
import { useElastic } from "./Glass";

function OrganizerThumb(props: {
  tab: DocTab;
  page: number;
  width: number;
  selected: boolean;
  dropBefore: boolean;
  dragging: boolean;
  onPointer: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onOpen: () => void;
}) {
  const [ref, inView] = useInView<HTMLDivElement>("400px");
  const src = useThumb(props.tab, props.page, Math.round(props.width * 1.5), inView);
  return (
    <div
      ref={ref}
      className={`org-item ${props.selected ? "is-selected" : ""} ${props.dragging ? "is-dragging" : ""}`}
      style={{ width: props.width }}
      draggable
      onClick={props.onPointer}
      onDoubleClick={props.onOpen}
      onDragStart={props.onDragStart}
      onDragOver={props.onDragOver}
      onDrop={props.onDrop}
    >
      {props.dropBefore && <span className="drop-indicator" />}
      <div className="org-thumb">
        {src ? <img src={src} alt="" draggable={false} /> : <div className="thumb-placeholder" />}
        {props.selected && <span className="org-check">✓</span>}
      </div>
      <span className="org-label">{props.page + 1}</span>
    </div>
  );
}

export function PageOrganizer({ tab }: { tab: DocTab }) {
  const { updateTab, apply, toast, set, goToPage } = useApp();
  const [size, setSize] = useState(150);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [drag, setDrag] = useState<number[] | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const sel = tab.selectedPages;
  const barRef = useElastic<HTMLDivElement>();
  const setSel = (pages: number[]) => updateTab(tab.id, { selectedPages: [...new Set(pages)].sort((a, b) => a - b) });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "Delete" && sel.length) remove();
      if (e.key === "a" && e.ctrlKey) {
        e.preventDefault();
        setSel(Array.from({ length: tab.pageCount }, (_, i) => i));
      }
      if (e.key === "Escape") setSel([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function click(e: React.MouseEvent, page: number) {
    if (e.shiftKey && anchor != null) {
      const [a, b] = [Math.min(anchor, page), Math.max(anchor, page)];
      setSel([...(e.ctrlKey ? sel : []), ...Array.from({ length: b - a + 1 }, (_, i) => a + i)]);
    } else if (e.ctrlKey || e.metaKey) {
      setSel(sel.includes(page) ? sel.filter((p) => p !== page) : [...sel, page]);
      setAnchor(page);
    } else {
      setSel(sel.length === 1 && sel[0] === page ? [] : [page]);
      setAnchor(page);
    }
  }

  async function drop(target: number) {
    const moving = drag;
    setDrag(null);
    setDropAt(null);
    if (!moving) return;
    const rest = Array.from({ length: tab.pageCount }, (_, i) => i).filter((i) => !moving.includes(i));
    const insertAt = rest.filter((i) => i < target).length;
    const order = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
    if (order.every((p, i) => p === i)) return;
    if (await apply({ kind: "reorderPages", order })) setSel(moving.map((_, i) => insertAt + i));
  }

  const rotate = (delta: number) => apply({ kind: "rotatePages", pages: sel, delta });

  async function remove() {
    if (sel.length >= tab.pageCount) {
      toast("Mindestens eine Seite muss erhalten bleiben.", "error");
      return;
    }
    if (await apply({ kind: "deletePages", pages: sel })) setSel([]);
  }

  async function extract() {
    const base = (tab.path ?? tab.sourcePath).replace(/\.[^./]+$/, "");
    const target = await window.ah.saveDialog(`${base}-seiten.pdf`);
    if (!target) return;
    await window.ah.writeFile(target, await engine.extract(tab.id, sel));
    toast(`${sel.length} ${sel.length === 1 ? "Seite" : "Seiten"} exportiert`, "success");
  }

  async function split() {
    // Each selected page starts a new part; with nothing selected, split into single pages.
    const starts = [...new Set([0, ...(sel.length ? sel : Array.from({ length: tab.pageCount }, (_, i) => i))])].sort((a, b) => a - b);
    if (starts.length < 2) {
      toast("Wähle die Seiten, mit denen ein neuer Teil beginnen soll.");
      return;
    }
    const base = (tab.path ?? tab.sourcePath).replace(/\.[^./]+$/, "");
    const target = await window.ah.saveDialog(`${base}-teil.pdf`);
    if (!target) return;
    const stem = target.replace(/\.pdf$/i, "");
    for (let i = 0; i < starts.length; i++) {
      const end = starts[i + 1] ?? tab.pageCount;
      const pages = Array.from({ length: end - starts[i] }, (_, k) => starts[i] + k);
      await window.ah.writeFile(`${stem}-${i + 1}.pdf`, await engine.extract(tab.id, pages));
    }
    toast(`In ${starts.length} Dateien aufgeteilt`, "success");
  }

  async function insertFile() {
    const paths = await window.ah.openDialog({ title: "Seiten aus Datei einfügen" });
    let at = sel.length ? Math.max(...sel) + 1 : tab.pageCount;
    for (const p of paths) {
      set({ busy: "Füge Seiten ein …" });
      try {
        const file = await window.ah.readDoc(p);
        const before = useApp.getState().tabs.find((t) => t.id === tab.id)!.pageCount;
        if (await apply({ kind: "insertPdf", at, bytes: file.bytes, name: file.kind === "office" ? "x.pdf" : file.name })) {
          const after = useApp.getState().tabs.find((t) => t.id === tab.id)!.pageCount;
          at += after - before;
        }
      } catch (e) {
        toast(String(e), "error");
      } finally {
        set({ busy: null });
      }
    }
  }

  async function insertBlank() {
    const at = sel.length ? Math.max(...sel) + 1 : tab.pageCount;
    if (await apply({ kind: "insertBlank", at })) setSel([at]);
  }

  return (
    <div className="organizer">
      <div className="org-toolbar">
        <h2>
          {tab.pageCount} {tab.pageCount === 1 ? "Seite" : "Seiten"}
        </h2>
        <span className="muted">Ziehen zum Sortieren · Umschalt-Klick wählt einen Bereich · Doppelklick öffnet</span>
        <span className="spacer" />
        <button className="btn sm flat" onClick={insertBlank} title="Leere Seite einfügen">
          <FilePlus size={15} /> Leere Seite
        </button>
        <button className="btn sm flat" onClick={insertFile} title="Seiten aus Datei einfügen">
          <FilePlus2 size={15} /> Aus Datei
        </button>
        <button className="btn sm" onClick={() => setSel(sel.length === tab.pageCount ? [] : Array.from({ length: tab.pageCount }, (_, i) => i))}>
          {sel.length === tab.pageCount ? "Auswahl aufheben" : "Alle auswählen"}
        </button>
        <div className="size-slider">
          <ImageIcon size={13} />
          <input type="range" min={90} max={280} value={size} onChange={(e) => setSize(+e.target.value)} aria-label="Miniaturgröße" />
          <ImageIcon size={17} />
        </div>
      </div>

      <div
        className="org-grid"
        style={{ ["--w" as string]: `${size}px` }}
        onClick={(e) => e.target === e.currentTarget && setSel([])}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.target === e.currentTarget) setDropAt(tab.pageCount);
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (e.target === e.currentTarget) drop(tab.pageCount);
        }}
      >
        {Array.from({ length: tab.pageCount }, (_, i) => (
          <OrganizerThumb
            key={`${tab.version}-${i}`}
            tab={tab}
            page={i}
            width={size}
            selected={sel.includes(i)}
            dragging={!!drag?.includes(i)}
            dropBefore={dropAt === i}
            onPointer={(e) => click(e, i)}
            onOpen={() => {
              set({ mode: "view" });
              setTimeout(() => goToPage(i), 50);
            }}
            onDragStart={(e) => {
              const moving = sel.includes(i) ? sel : [i];
              if (!sel.includes(i)) setSel([i]);
              setDrag(moving);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", moving.join(","));
            }}
            onDragOver={(e) => {
              e.preventDefault();
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              drop(dropAt ?? i);
            }}
          />
        ))}
        {dropAt === tab.pageCount && <span className="drop-indicator end" />}
      </div>

      {sel.length > 0 && (
        <div className="action-bar floating glass-elastic" ref={barRef}>
          <span className="action-count">
            {sel.length} {sel.length === 1 ? "Seite" : "Seiten"} ausgewählt
          </span>
          <button className="icon-btn sm" title="Nach links drehen" onClick={() => rotate(-90)}>
            <RotateCcw size={16} />
          </button>
          <button className="icon-btn sm" title="Nach rechts drehen" onClick={() => rotate(90)}>
            <RotateCw size={16} />
          </button>
          <span className="v-sep" />
          <button className="btn sm flat" onClick={extract}>
            <FileOutput size={15} /> Extrahieren
          </button>
          <button className="btn sm flat" onClick={insertFile}>
            <FilePlus2 size={15} /> Aus Datei einfügen
          </button>
          <button className="btn sm flat" onClick={split} title="Jede ausgewählte Seite beginnt eine neue Datei">
            <Scissors size={15} /> Teilen
          </button>
          <button className="btn sm flat danger" onClick={remove}>
            <Trash2 size={15} /> Löschen
          </button>
          <span className="v-sep" />
          <button className="icon-btn sm" title="Auswahl aufheben (Esc)" onClick={() => setSel([])}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { ChevronRight, MessageSquare, Highlighter, Underline, Strikethrough, PenLine, Square, Circle, MoveUpRight, StickyNote, Type, Image } from "lucide-react";
import { renderThumb } from "../engine/pdfjs";
import type { OutlineNode } from "../engine/types";
import { useApp, type DocTab } from "../store/store";
import { relativeTime, rgbCss } from "../util";
import { SegThumb } from "./Glass";

export function Sidebar({ tab }: { tab: DocTab }) {
  const sidebarTab = useApp((s) => s.sidebarTab);
  const set = useApp((s) => s.set);
  const counts = { comments: tab.annots.length };
  return (
    <aside className="sidebar">
      <div className="segmented sidebar-tabs">
        <SegThumb dep={sidebarTab} />
        {(
          [
            ["thumbs", "Seiten"],
            ["outline", "Inhalt"],
            ["comments", "Kommentare"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={sidebarTab === id ? "is-active" : ""} onClick={() => set({ sidebarTab: id })}>
            {label}
            {id === "comments" && counts.comments > 0 && <span className="count">{counts.comments}</span>}
          </button>
        ))}
      </div>
      <div className="sidebar-body">
        {sidebarTab === "thumbs" && <Thumbnails tab={tab} />}
        {sidebarTab === "outline" && <Outline tab={tab} />}
        {sidebarTab === "comments" && <Comments tab={tab} />}
      </div>
    </aside>
  );
}

export function useThumb(tab: DocTab, page: number, width: number, visible: boolean) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    renderThumb(tab.pdf, page, width)
      .then((url) => alive && setSrc(url))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [tab.pdf, page, width, visible]);
  return src;
}

export function useInView<T extends Element>(rootMargin = "300px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setInView(true), { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  return [ref, inView] as const;
}

function Thumb({ tab, page }: { tab: DocTab; page: number }) {
  const [ref, inView] = useInView<HTMLButtonElement>();
  const src = useThumb(tab, page, 240, inView);
  const goToPage = useApp((s) => s.goToPage);
  const isCurrent = tab.page === page;
  useEffect(() => {
    if (isCurrent) ref.current?.scrollIntoView({ block: "nearest" });
  }, [isCurrent, ref]);
  return (
    <button ref={ref} className={`thumb ${isCurrent ? "is-current" : ""}`} onClick={() => goToPage(page)}>
      <div className="thumb-img">{src ? <img src={src} alt="" /> : <div className="thumb-placeholder" />}</div>
      <span className="thumb-label">{page + 1}</span>
    </button>
  );
}

function Thumbnails({ tab }: { tab: DocTab }) {
  return (
    <div className="thumbs">
      {Array.from({ length: tab.pageCount }, (_, i) => (
        <Thumb key={`${tab.version}-${i}`} tab={tab} page={i} />
      ))}
    </div>
  );
}

function OutlineItem({ node, depth }: { node: OutlineNode; depth: number }) {
  const [open, setOpen] = useState(depth === 0);
  const goToPage = useApp((s) => s.goToPage);
  return (
    <div className="outline-item">
      <div className="outline-row" style={{ paddingLeft: 8 + depth * 14 }}>
        {node.children.length > 0 ? (
          <button className={`outline-toggle ${open ? "is-open" : ""}`} onClick={() => setOpen(!open)}>
            <ChevronRight size={13} />
          </button>
        ) : (
          <span className="outline-toggle" />
        )}
        <button className="outline-title" onClick={() => node.page != null && goToPage(node.page)}>
          {node.title}
        </button>
        {node.page != null && <span className="outline-page">{node.page + 1}</span>}
      </div>
      {open && node.children.map((c, i) => <OutlineItem key={i} node={c} depth={depth + 1} />)}
    </div>
  );
}

function Outline({ tab }: { tab: DocTab }) {
  if (!tab.outline.length) return <div className="sidebar-empty">Dieses Dokument hat kein Inhaltsverzeichnis.</div>;
  return (
    <div className="outline">
      {tab.outline.map((n, i) => (
        <OutlineItem key={i} node={n} depth={0} />
      ))}
    </div>
  );
}

const ANNOT_ICON: Record<string, typeof Highlighter> = {
  Highlight: Highlighter, Underline, StrikeOut: Strikethrough, Ink: PenLine, Square, Circle, Line: MoveUpRight,
  Text: StickyNote, FreeText: Type, Stamp: Image,
};
const ANNOT_LABEL: Record<string, string> = {
  Highlight: "Markierung", Underline: "Unterstreichung", StrikeOut: "Durchgestrichen", Ink: "Freihand", Square: "Rechteck",
  Circle: "Ellipse", Line: "Linie", Text: "Notiz", FreeText: "Textfeld", Stamp: "Bild",
};

function Comments({ tab }: { tab: DocTab }) {
  const goToPage = useApp((s) => s.goToPage);
  if (!tab.annots.length)
    return (
      <div className="sidebar-empty">
        <MessageSquare size={22} />
        <p>Noch keine Anmerkungen.</p>
        <p className="muted">Wechsle in den Modus „Annotieren“, um zu markieren, zu zeichnen oder Notizen zu setzen.</p>
      </div>
    );
  return (
    <div className="comments">
      {tab.annots.map((a) => {
        const Icon = ANNOT_ICON[a.type] ?? MessageSquare;
        return (
          <button key={`${a.page}-${a.index}`} className="comment" onClick={() => goToPage(a.page, a.rect[1])}>
            <span className="comment-icon" style={{ color: a.color ? rgbCss(a.color) : undefined }}>
              <Icon size={14} />
            </span>
            <span className="comment-main">
              <span className="comment-head">
                <b>{ANNOT_LABEL[a.type] ?? a.type}</b>
                <span className="muted">S. {a.page + 1}{a.modified ? ` · ${relativeTime(a.modified)}` : ""}</span>
              </span>
              {a.contents && <span className="comment-text">{a.contents}</span>}
              {a.author && <span className="comment-author muted">{a.author}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

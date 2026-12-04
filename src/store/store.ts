import { create } from "zustand";
import { engine } from "../engine/client";
import { loadPdf, renderThumb, type PdfDoc } from "../engine/pdfjs";
import type { AnnotInfo, DocState, EditOp, OutlineNode, Quad, RGB } from "../engine/types";
import type { OpenedFile } from "../global";

export type Mode = "view" | "annotate" | "edit" | "pages";
export type Tool =
  | "select" | "highlight" | "underline" | "strike" | "ink" | "rect" | "ellipse" | "arrow" | "line"
  | "note" | "text" | "image" | "signature";
export type FitMode = "page" | "width" | null;
export type SidebarTab = "thumbs" | "outline" | "comments";
export type UiStyle = "adwaita" | "glass";
export type Scheme = "system" | "light" | "dark" | "oled";

export interface SearchHit {
  page: number;
  quads: Quad[];
}

export interface DocTab {
  id: string;
  path: string | null;
  sourcePath: string;
  name: string;
  kind: OpenedFile["kind"];
  pdf: PdfDoc;
  pageCount: number;
  version: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  page: number;
  zoom: number;
  fit: FitMode;
  rotation: number;
  spread: boolean;
  selectedPages: number[];
  outline: OutlineNode[];
  annots: AnnotInfo[];
  search: { query: string; hits: SearchHit[]; index: number };
}

export interface Toast {
  id: number;
  kind: "info" | "error" | "success";
  text: string;
}

export interface PendingPlacement {
  kind: "image" | "signature";
  dataUrl: string;
  bytes: Uint8Array;
  aspect: number;
}

interface AppState {
  tabs: DocTab[];
  activeId: string | null;
  dark: boolean;
  uiStyle: UiStyle;
  scheme: Scheme;
  setAppearance: (patch: { uiStyle?: UiStyle; scheme?: Scheme }) => void;
  mode: Mode;
  tool: Tool;
  color: RGB;
  strokeWidth: number;
  fontSize: number;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  searchOpen: boolean;
  presenting: boolean;
  busy: string | null;
  toasts: Toast[];
  dialog: null | { type: "signature" } | { type: "password"; id: string; file: OpenedFile; retry?: boolean } | { type: "unsaved"; ids: string[]; then: "close-tab" | "quit" } | { type: "about" } | { type: "shortcuts" } | { type: "properties" } | { type: "new" };
  placement: PendingPlacement | null;
  scale: number;
  scrollRequest: { page: number; seq: number; y?: number } | null;

  set: (patch: Partial<AppState>) => void;
  active: () => DocTab | undefined;
  updateTab: (id: string, patch: Partial<DocTab>) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  openPaths: (paths: string[]) => Promise<void>;
  openFile: (file: OpenedFile, password?: string) => Promise<void>;
  newDocument: (from: { width: number; height: number; pages: number } | { files: string[] }) => Promise<void>;
  closeTab: (id: string, force?: boolean) => Promise<void>;
  apply: (op: EditOp, id?: string) => Promise<boolean>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  save: (id?: string, saveAs?: boolean) => Promise<boolean>;
  goToPage: (page: number, y?: number) => void;
  runSearch: (query: string) => Promise<void>;
  stepSearch: (dir: 1 | -1) => void;
  refreshAnnots: (id?: string) => Promise<void>;
}

let tabSeq = 0;
let toastSeq = 0;
let scrollSeq = 0;

// Edits keep their live preview until the re-rendered page is actually on screen, so nothing blinks.
const paintWaiters: { pdf: PdfDoc; page: number; resolve: () => void }[] = [];

/** Called by PageView once a page of `pdf` has been painted. */
export function notifyPainted(pdf: PdfDoc, page: number) {
  for (let i = paintWaiters.length - 1; i >= 0; i--) {
    const w = paintWaiters[i];
    if (w.pdf === pdf && w.page === page) {
      paintWaiters.splice(i, 1);
      w.resolve();
    }
  }
}

function waitPainted(pdf: PdfDoc, page: number, timeout = 1500) {
  return new Promise<void>((resolve) => {
    const w = { pdf, page, resolve };
    paintWaiters.push(w);
    setTimeout(() => notifyPainted(pdf, page), timeout);
  });
}

function errText(e: unknown) {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e);
}

export const useApp = create<AppState>((set, get) => {
  async function commit(id: string, state: DocState, dirty = true, page?: number) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    const pdf = await loadPdf(state.bytes);
    const old = tab.pdf;
    get().updateTab(id, {
      pdf,
      pageCount: state.pageCount,
      version: tab.version + 1,
      dirty,
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      page: Math.min(tab.page, state.pageCount - 1),
      selectedPages: tab.selectedPages.filter((p) => p < state.pageCount),
      search: { query: tab.search.query, hits: [], index: 0 },
    });
    setTimeout(() => old.loadingTask.destroy(), 3000);
    get().refreshAnnots(id);
    engine.outline(id).then((outline) => get().updateTab(id, { outline }));
    if (page != null) await waitPainted(pdf, page);
  }

  return {
    tabs: [],
    activeId: null,
    dark: false,
    uiStyle: "glass",
    scheme: "system",
    setAppearance(patch) {
      set(patch);
      const { uiStyle, scheme } = get();
      window.ah.getSettings().then((cur) => window.ah.setSettings({ ...cur, uiStyle, scheme }));
    },
    mode: "view",
    tool: "select",
    color: [0.98, 0.8, 0.2],
    strokeWidth: 2,
    fontSize: 14,
    sidebarOpen: true,
    sidebarTab: "thumbs",
    searchOpen: false,
    presenting: false,
    busy: null,
    toasts: [],
    dialog: null,
    placement: null,
    scale: 1,
    scrollRequest: null,

    set: (patch) => set(patch),
    active: () => get().tabs.find((t) => t.id === get().activeId),
    updateTab: (id, patch) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),

    toast(text, kind = "info") {
      const id = ++toastSeq;
      set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === "error" ? 6000 : 3200);
    },

    async openPaths(paths) {
      for (const p of paths) {
        const existing = get().tabs.find((t) => t.sourcePath === p);
        if (existing) {
          set({ activeId: existing.id });
          continue;
        }
        const ext = p.split(".").pop()?.toLowerCase();
        set({ busy: ext && !["pdf"].includes(ext) ? `${p.split("/").pop()} wird vorbereitet …` : "Öffne Dokument …" });
        try {
          await get().openFile(await window.ah.readDoc(p));
        } catch (e) {
          get().toast(`Konnte „${p.split("/").pop()}“ nicht öffnen: ${errText(e)}`, "error");
        } finally {
          set({ busy: null });
        }
      }
    },

    async openFile(file, password) {
      const id = `doc${++tabSeq}`;
      const res = await engine.open(id, file.bytes, file.name);
      let state: DocState | null = res.needsPassword ? null : (res as DocState);
      if (res.needsPassword) {
        state = password ? await engine.authenticate(id, password) : null;
        if (!state) {
          await engine.close(id);
          set({ dialog: { type: "password", id, file, retry: !!password } });
          return;
        }
      }
      const pdf = await loadPdf(state!.bytes);
      const isPdf = file.kind === "pdf";
      const tab: DocTab = {
        id,
        path: isPdf ? file.path : null,
        sourcePath: file.path,
        name: file.name,
        kind: file.kind,
        pdf,
        pageCount: state!.pageCount,
        version: 0,
        dirty: false,
        canUndo: false,
        canRedo: false,
        page: 0,
        zoom: 1,
        fit: "width",
        rotation: 0,
        spread: false,
        selectedPages: [],
        outline: [],
        annots: [],
        search: { query: "", hits: [], index: 0 },
      };
      set((s) => ({ tabs: [...s.tabs, tab], activeId: id, dialog: null, mode: s.mode === "pages" ? "view" : s.mode }));
      engine.outline(id).then((outline) => {
        get().updateTab(id, { outline });
      });
      get().refreshAnnots(id);
      if (!file.path) return;
      renderThumb(pdf, 0, 220)
        .then((thumb) => window.ah.recentAdd({ path: file.path, name: file.name, kind: file.kind, pages: state!.pageCount, thumb }))
        .catch(() => undefined);
    },

    async newDocument(from) {
      set({ dialog: null, busy: "Erstelle PDF …" });
      try {
        let bytes: Uint8Array;
        if ("files" in from) {
          const parts: { bytes: Uint8Array; name: string }[] = [];
          for (const p of from.files) {
            const f = await window.ah.readDoc(p);
            parts.push({ bytes: f.bytes, name: f.kind === "office" ? "x.pdf" : f.name });
          }
          bytes = await engine.compose(parts);
        } else bytes = await engine.blank(from.width, from.height, from.pages);
        const taken = new Set(get().tabs.map((t) => t.name));
        let name = "Unbenannt.pdf";
        for (let n = 2; taken.has(name); n++) name = `Unbenannt ${n}.pdf`;
        await get().openFile({ path: "", name, kind: "pdf", size: bytes.length, bytes });
        const tab = get().active();
        if (tab) get().updateTab(tab.id, { path: null, sourcePath: name, dirty: true });
        // A blank document is meant to be written on; edit mode lets a click anywhere start a line of text.
        if (!("files" in from)) set({ mode: "edit", tool: "select" });
      } catch (e) {
        get().toast(`PDF konnte nicht erstellt werden: ${errText(e)}`, "error");
      } finally {
        set({ busy: null });
      }
    },

    async closeTab(id, force = false) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return;
      if (tab.dirty && !force) {
        set({ dialog: { type: "unsaved", ids: [id], then: "close-tab" } });
        return;
      }
      tab.pdf.loadingTask.destroy();
      engine.close(id);
      set((s) => {
        const idx = s.tabs.findIndex((t) => t.id === id);
        const tabs = s.tabs.filter((t) => t.id !== id);
        const activeId = s.activeId === id ? (tabs[idx] ?? tabs[idx - 1])?.id ?? null : s.activeId;
        return { tabs, activeId, mode: tabs.length ? s.mode : "view" };
      });
    },

    async apply(op, id = get().activeId ?? undefined) {
      if (!id) return false;
      try {
        set({ busy: null });
        await commit(id, await engine.apply(id, op), true, "page" in op ? op.page : undefined);
        return true;
      } catch (e) {
        get().toast(errText(e), "error");
        return false;
      }
    },

    async undo() {
      const tab = get().active();
      if (!tab?.canUndo) return;
      await commit(tab.id, await engine.undo(tab.id));
    },

    async redo() {
      const tab = get().active();
      if (!tab?.canRedo) return;
      await commit(tab.id, await engine.redo(tab.id));
    },

    async save(id = get().activeId ?? undefined, saveAs = false) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return false;
      let target = tab.path;
      if (!target || saveAs) {
        const base = (tab.path ?? tab.sourcePath).replace(/\.[^./]+$/, "");
        target = await window.ah.saveDialog(`${base}.pdf`);
        if (!target) return false;
      }
      try {
        const bytes = await engine.save(tab.id);
        await window.ah.writeFile(target, bytes);
        get().updateTab(tab.id, { path: target, name: target.split("/").pop()!, dirty: false, kind: "pdf", sourcePath: target });
        get().toast("Gespeichert", "success");
        return true;
      } catch (e) {
        get().toast(`Speichern fehlgeschlagen: ${errText(e)}`, "error");
        return false;
      }
    },

    goToPage(page, y) {
      const tab = get().active();
      if (!tab) return;
      const p = Math.max(0, Math.min(page, tab.pageCount - 1));
      get().updateTab(tab.id, { page: p });
      set({ scrollRequest: { page: p, y, seq: ++scrollSeq } });
    },

    async runSearch(query) {
      const tab = get().active();
      if (!tab) return;
      const hits = query.trim() ? await engine.search(tab.id, query.trim()) : [];
      get().updateTab(tab.id, { search: { query, hits, index: 0 } });
      if (hits.length) get().goToPage(hits[0].page, hits[0].quads[0][1]);
    },

    stepSearch(dir) {
      const tab = get().active();
      if (!tab || !tab.search.hits.length) return;
      const n = tab.search.hits.length;
      const index = (tab.search.index + dir + n) % n;
      get().updateTab(tab.id, { search: { ...tab.search, index } });
      const hit = tab.search.hits[index];
      get().goToPage(hit.page, hit.quads[0][1]);
    },

    async refreshAnnots(id = get().activeId ?? undefined) {
      if (!id) return;
      const annots = await engine.annotations(id);
      get().updateTab(id, { annots });
    },
  };
});

// Handy for debugging from DevTools.
(window as unknown as { __app: typeof useApp }).__app = useApp;

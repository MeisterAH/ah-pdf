import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, FileDown } from "lucide-react";
import { useApp } from "./store/store";
import { HeaderBar, TabBar, openWithDialog, setMode, isLocked } from "./components/HeaderBar";
import { Viewer } from "./components/Viewer";
import { Sidebar } from "./components/Sidebar";
import { PageOrganizer } from "./components/PageOrganizer";
import { Welcome } from "./components/Welcome";
import { Dialogs } from "./components/Dialogs";
import { EditPalette, OfficeBanner, PlacementBar, SearchBar, ToolPalette, TOOL_KEYS, selectTool } from "./components/Toolbars";
import { Presentation } from "./components/Presentation";
import { printDoc } from "./print";
import { GlassFilter } from "./components/Glass";

export function App() {
  const { tabs, activeId, mode, sidebarOpen, searchOpen, presenting, busy, toasts, dark, uiStyle, scheme, set } = useApp();
  const tab = tabs.find((t) => t.id === activeId);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);
  const chromeRef = useRef<HTMLDivElement>(null);

  // Glass style lets content scroll under the header; expose its height for padding.
  useEffect(() => {
    const el = chromeRef.current!;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--chrome-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Theme follows GNOME's color-scheme until the user overrides it from the menu.
  useEffect(() => {
    window.ah.isDark().then((d) => set({ dark: d }));
    window.ah.getSettings().then((st) => {
      const patch: Partial<ReturnType<typeof useApp.getState>> = {};
      if (st.uiStyle === "adwaita" || st.uiStyle === "glass") patch.uiStyle = st.uiStyle;
      if (["system", "light", "dark", "oled"].includes(st.scheme as string)) patch.scheme = st.scheme as typeof scheme;
      set(patch);
    });
    return window.ah.onThemeChanged((d) => set({ dark: d }));
  }, [set]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = scheme === "system" ? (dark ? "dark" : "light") : scheme === "oled" ? "dark" : scheme;
    root.dataset.oled = String(scheme === "oled");
    root.dataset.style = uiStyle;
  }, [dark, scheme, uiStyle]);

  useEffect(() => {
    window.ah.initialPaths().then((p) => {
      if (p.length) useApp.getState().openPaths(p);
    });
    const offOpen = window.ah.onOpenPaths((p) => useApp.getState().openPaths(p));
    const offClose = window.ah.onCloseRequested(() => {
      const dirty = useApp.getState().tabs.filter((t) => t.dirty).map((t) => t.id);
      if (dirty.length) set({ dialog: { type: "unsaved", ids: dirty, then: "quit" } });
      else window.ah.forceClose();
    });
    return () => {
      offOpen();
      offClose();
    };
  }, [set]);

  // Office conversions open in view mode; fall back when switching to such a tab.
  useEffect(() => {
    if (tab && isLocked(tab) && (mode === "annotate" || mode === "edit")) set({ mode: "view" });
  }, [tab, mode, set]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState();
      const t = s.active();
      const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (s.presenting) return;
      if (ctrl && k === "o") return e.preventDefault(), openWithDialog();
      if (ctrl && k === "n") return e.preventDefault(), s.set({ dialog: { type: "new" } });
      if (ctrl && k === "s") return e.preventDefault(), t && s.save(t.id, e.shiftKey || isLocked(t));
      if (ctrl && k === "w") return e.preventDefault(), t && s.closeTab(t.id);
      if (ctrl && k === "p") return e.preventDefault(), t && printDoc(t);
      if (ctrl && k === "f") return e.preventDefault(), t && s.set({ searchOpen: true });
      if (ctrl && k === "d") return e.preventDefault(), t && s.set({ dialog: { type: "properties" } });
      if (ctrl && (k === "?" || (e.shiftKey && k === "ß"))) return e.preventDefault(), s.set({ dialog: { type: "shortcuts" } });
      if (ctrl && k === "tab" && s.tabs.length > 1) {
        e.preventDefault();
        const i = s.tabs.findIndex((x) => x.id === s.activeId);
        const n = s.tabs.length;
        return s.set({ activeId: s.tabs[(i + (e.shiftKey ? -1 : 1) + n) % n].id });
      }
      if (!t) return;
      if (ctrl && !typing && k === "z") return e.preventDefault(), e.shiftKey ? s.redo() : s.undo();
      if (ctrl && !typing && k === "y") return e.preventDefault(), s.redo();
      if (ctrl && e.altKey && ["1", "2", "3", "4"].includes(k)) return e.preventDefault(), setMode((["view", "annotate", "edit", "pages"] as const)[+k - 1]);
      if (ctrl && (k === "+" || k === "=")) return e.preventDefault(), s.updateTab(t.id, { zoom: Math.min(5, s.scale * 1.2), fit: null });
      if (ctrl && k === "-") return e.preventDefault(), s.updateTab(t.id, { zoom: Math.max(0.1, s.scale / 1.2), fit: null });
      if (ctrl && k === "0") return e.preventDefault(), s.updateTab(t.id, { fit: "page" });
      if (ctrl && k === "9") return e.preventDefault(), s.updateTab(t.id, { fit: "width" });
      if (ctrl && k === "1") return e.preventDefault(), s.updateTab(t.id, { zoom: 1, fit: null });
      if (ctrl && k === "r" && s.mode === "view") return e.preventDefault(), s.updateTab(t.id, { rotation: (t.rotation + 90) % 360 });
      if (e.key === "F9") return e.preventDefault(), s.set({ sidebarOpen: !s.sidebarOpen });
      if (e.key === "F5") return e.preventDefault(), s.set({ presenting: true });
      if (typing || ctrl || e.altKey) return;
      if (e.key === "Escape") {
        if (s.placement) return s.set({ placement: null, tool: "select" });
        if (s.searchOpen) return s.set({ searchOpen: false });
        if (s.tool !== "select") return s.set({ tool: "select" });
      }
      if (s.mode === "pages") return;
      if (e.key === "PageDown" || (e.key === " " && !e.shiftKey && s.mode === "view" && t.fit === "page")) return e.preventDefault(), s.goToPage(t.page + 1);
      if (e.key === "PageUp") return e.preventDefault(), s.goToPage(t.page - 1);
      if (e.key === "Home" && s.mode === "view") return s.goToPage(0);
      if (e.key === "End" && s.mode === "view") return s.goToPage(t.pageCount - 1);
      if (s.mode === "annotate" && TOOL_KEYS[k]) return selectTool(TOOL_KEYS[k]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const files = (e: React.DragEvent) => [...e.dataTransfer.files].map((f) => window.ah.pathForFile(f)).filter(Boolean);
  const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  const showSidebar = tab && sidebarOpen && (mode === "view" || mode === "annotate");

  return (
    <div
      className="app"
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return;
        dragDepth.current++;
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return;
        if (--dragDepth.current <= 0) setDragOver(false);
      }}
      onDragOver={(e) => isFileDrag(e) && e.preventDefault()}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragOver(false);
        useApp.getState().openPaths(files(e));
      }}
    >
      <div className="chrome" ref={chromeRef}>
        <HeaderBar />
        <TabBar />
        {tab && <OfficeBanner tab={tab} />}
      </div>
      <div className="main">
        {!tab && <Welcome />}
        {tab && showSidebar && <Sidebar tab={tab} />}
        {tab && (
          <div className="canvas">
            {mode === "pages" ? (
              <PageOrganizer tab={tab} />
            ) : (
              <>
                <Viewer key={tab.id} tab={tab} />
                <div className="canvas-top">
                  {mode === "annotate" && <ToolPalette />}
                  {mode === "edit" && <EditPalette />}
                  {searchOpen && <SearchBar key={tab.id} tab={tab} />}
                </div>
                <PlacementBar />
                {mode === "edit" && <div className="edit-footnote">Text anklicken zum Ändern, freie Stelle für neuen Text · Das Layout kann sich verschieben.</div>}
              </>
            )}
          </div>
        )}
      </div>

      {dragOver && (
        <div className="drop-overlay">
          <div className="drop-card">
            <FileDown size={28} />
            <span>Zum Öffnen loslassen</span>
          </div>
        </div>
      )}
      {busy && (
        <div className="busy">
          <Loader2 size={16} className="spin" />
          <span>{busy}</span>
        </div>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === "error" ? <AlertCircle size={16} /> : t.kind === "success" ? <CheckCircle2 size={16} /> : <Info size={16} />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {presenting && tab && <Presentation tab={tab} />}
      <Dialogs />
      <GlassFilter />
    </div>
  );
}

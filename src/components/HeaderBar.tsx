import { useEffect, useRef, useState } from "react";
import {
  FilePlus2,
  PanelLeft, Plus, X, Search, Menu, Minus, Square, Copy, Eye, Highlighter, PencilLine, LayoutGrid, FileText, Save,
  Undo2, Redo2, Printer, FolderOpen, Info, Keyboard, Presentation, FileDown, Moon, Sun, SunMoon, Circle, Sparkles, PanelsTopLeft, FileSpreadsheet, Presentation as Slides, FileImage,
} from "lucide-react";
import { useApp, type Mode } from "../store/store";
import { printDoc } from "../print";
import { engine } from "../engine/client";
import { Pager, ZoomControl } from "./Toolbars";
import { SegThumb } from "./Glass";

const MODES: { id: Mode; label: string; icon: typeof Eye; key: string }[] = [
  { id: "view", label: "Ansehen", icon: Eye, key: "1" },
  { id: "annotate", label: "Annotieren", icon: Highlighter, key: "2" },
  { id: "edit", label: "Bearbeiten", icon: PencilLine, key: "3" },
  { id: "pages", label: "Seiten", icon: LayoutGrid, key: "4" },
];

export async function openWithDialog() {
  const paths = await window.ah.openDialog();
  if (paths.length) await useApp.getState().openPaths(paths);
}

export function setMode(mode: Mode) {
  const s = useApp.getState();
  const tab = s.active();
  if (tab && isLocked(tab) && (mode === "annotate" || mode === "edit")) {
    s.toast("Speichere die Datei zuerst als PDF, um sie zu bearbeiten.");
    return;
  }
  s.set({ mode, tool: "select", placement: null });
}

// Office conversions are view-only until they have been saved as a PDF.
export const isLocked = (tab: { kind: string; path: string | null }) => tab.kind === "office" && !tab.path;

export function docIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["xlsx", "xls", "ods", "csv"].includes(ext)) return FileSpreadsheet;
  if (["pptx", "ppt", "odp"].includes(ext)) return Slides;
  if (["png", "jpg", "jpeg", "tif", "tiff", "gif", "webp", "bmp"].includes(ext)) return FileImage;
  return FileText;
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    window.ah.isMaximized().then(setMaximized);
    return window.ah.onMaximized(setMaximized);
  }, []);
  return (
    <div className="win-controls">
      <button className="win-btn" title="Minimieren" onClick={() => window.ah.minimize()}>
        <Minus size={13} strokeWidth={2.2} />
      </button>
      <button className="win-btn" title={maximized ? "Wiederherstellen" : "Maximieren"} onClick={() => window.ah.toggleMaximize()}>
        {maximized ? <Copy size={10} strokeWidth={2.4} /> : <Square size={10} strokeWidth={2.4} />}
      </button>
      <button className="win-btn" title="Schließen" onClick={() => window.ah.close()}>
        <X size={13} strokeWidth={2.2} />
      </button>
    </div>
  );
}

export function HeaderBar() {
  const { mode, sidebarOpen, searchOpen, set, active } = useApp();
  const tab = active();
  const [menuOpen, setMenuOpen] = useState(false);
  const locked = tab ? isLocked(tab) : false;

  return (
    <header className="headerbar" onDoubleClick={(e) => e.target === e.currentTarget && window.ah.toggleMaximize()}>
      <div className="hb-start">
        {tab && (
          <button
            className={`icon-btn ${sidebarOpen && mode !== "pages" && mode !== "edit" ? "is-on" : ""}`}
            title="Seitenleiste (F9)"
            disabled={mode === "pages"}
            onClick={() => set({ sidebarOpen: !sidebarOpen })}
          >
            <PanelLeft size={16} />
          </button>
        )}
        <button className="btn flat" title="Öffnen (Strg+O)" onClick={openWithDialog}>
          <FolderOpen size={16} />
          <span>Öffnen</span>
        </button>
      </div>

      <div className="hb-center" onDoubleClick={(e) => e.target === e.currentTarget && window.ah.toggleMaximize()}>
        {tab ? (
          <div className="segmented hb-modes" role="tablist">
            <SegThumb dep={mode} />
            {MODES.map((m) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={mode === m.id}
                className={mode === m.id ? "is-active" : ""}
                disabled={locked && (m.id === "annotate" || m.id === "edit")}
                title={`${m.label} (Strg+${m.key})`}
                onClick={() => setMode(m.id)}
              >
                <m.icon size={15} />
                <span>{m.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="hb-title">AH PDF</span>
        )}
      </div>

      <div className="hb-end">
        {tab && <Pager tab={tab} />}
        {tab && mode !== "pages" && <ZoomControl tab={tab} />}
        {tab && (
          <button className={`icon-btn ${searchOpen ? "is-on" : ""}`} title="Suchen (Strg+F)" onClick={() => set({ searchOpen: !searchOpen })}>
            <Search size={16} />
          </button>
        )}
        <div className="menu-anchor">
          <button className={`icon-btn ${menuOpen ? "is-on" : ""}`} title="Hauptmenü (F10)" onClick={() => setMenuOpen(!menuOpen)}>
            <Menu size={16} />
          </button>
          {menuOpen && <MainMenu onClose={() => setMenuOpen(false)} />}
        </div>
        <WindowControls />
      </div>
    </header>
  );
}

export function TabBar() {
  const { tabs, activeId, set, closeTab, active, undo, redo, save } = useApp();
  const tab = active();
  if (!tabs.length) return null;
  return (
    <div className="tabbar">
      <div className="tabs-scroll">
        {tabs.map((t) => {
          const Icon = docIcon(t.name);
          return (
            <div
              key={t.id}
              className={`doc-tab ${t.id === activeId ? "is-active" : ""}`}
              title={t.sourcePath}
              onClick={() => set({ activeId: t.id })}
              onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
            >
              <Icon size={14} className="doc-tab-icon" />
              <span className="doc-tab-name">{t.name}</span>
              {t.dirty && <span className="dirty-dot" title="Ungespeicherte Änderungen" />}
              <button
                className="doc-tab-close"
                title="Schließen (Strg+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.id);
                }}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
        <button className="icon-btn sm tab-add" title="Datei öffnen (Strg+O)" onClick={openWithDialog}>
          <Plus size={15} />
        </button>
      </div>
      {tab && (
        <div className="tabbar-actions">
          <button className="icon-btn sm" title="Rückgängig (Strg+Z)" disabled={!tab.canUndo} onClick={undo}>
            <Undo2 size={15} />
          </button>
          <button className="icon-btn sm" title="Wiederholen (Strg+Umschalt+Z)" disabled={!tab.canRedo} onClick={redo}>
            <Redo2 size={15} />
          </button>
          <button
            className={`btn sm ${tab.dirty ? "primary" : "flat"}`}
            title="Speichern (Strg+S)"
            disabled={!tab.dirty && !!tab.path}
            onClick={() => save(tab.id, isLocked(tab))}
          >
            <Save size={14} />
            <span>{isLocked(tab) ? "Als PDF speichern" : "Speichern"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function MainMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const s = useApp();
  const tab = s.active();
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest(".menu-anchor")) onClose();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [onClose]);
  const item = (icon: React.ReactNode, label: string, accel: string, fn: () => void, disabled = false) => (
    <button
      className="menu-item"
      disabled={disabled}
      onClick={() => {
        onClose();
        fn();
      }}
    >
      {icon}
      <span>{label}</span>
      <kbd>{accel}</kbd>
    </button>
  );
  return (
    <div className="popover menu main-menu" ref={ref}>
      {item(<FilePlus2 size={15} />, "Neues PDF …", "Strg+N", () => s.set({ dialog: { type: "new" } }))}
      {item(<FolderOpen size={15} />, "Öffnen …", "Strg+O", openWithDialog)}
      {item(<Save size={15} />, "Speichern", "Strg+S", () => s.save(), !tab)}
      {item(<Save size={15} />, "Speichern unter …", "Strg+Umschalt+S", () => s.save(undefined, true), !tab)}
      {item(<FileDown size={15} />, "Komprimierte Kopie speichern …", "", () => saveCompressed(), !tab)}
      {item(<Printer size={15} />, "Drucken …", "Strg+P", () => tab && printDoc(tab), !tab)}
      <div className="menu-sep" />
      {item(<Presentation size={15} />, "Präsentation", "F5", () => s.set({ presenting: true }), !tab)}
      {item(<Info size={15} />, "Dokumenteigenschaften", "Strg+D", () => s.set({ dialog: { type: "properties" } }), !tab)}
      <div className="menu-sep" />
      <div className="menu-section">
        <span className="menu-label">Stil</span>
        <div className="segmented sm full">
          <SegThumb dep={s.uiStyle} />
          <button className={s.uiStyle === "glass" ? "is-active" : ""} onClick={() => s.setAppearance({ uiStyle: "glass" })}>
            <Sparkles size={13} /> Liquid Glass
          </button>
          <button className={s.uiStyle === "adwaita" ? "is-active" : ""} onClick={() => s.setAppearance({ uiStyle: "adwaita" })}>
            <PanelsTopLeft size={13} /> Adwaita
          </button>
        </div>
        <span className="menu-label">Farbschema</span>
        <div className="segmented sm full">
          <SegThumb dep={s.scheme} />
          {(
            [
              ["system", "Auto", <SunMoon key="a" size={13} />],
              ["light", "Hell", <Sun key="b" size={13} />],
              ["dark", "Dunkel", <Moon key="c" size={13} />],
              ["oled", "OLED", <Circle key="d" size={13} fill="currentColor" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} className={s.scheme === id ? "is-active" : ""} title={id === "oled" ? "Reines Schwarz für OLED-Displays" : label} onClick={() => s.setAppearance({ scheme: id })}>
              {icon} {label}
            </button>
          ))}
        </div>
      </div>
      <div className="menu-sep" />
      {item(<Keyboard size={15} />, "Tastenkürzel", "Strg+?", () => s.set({ dialog: { type: "shortcuts" } }))}
      {item(<Info size={15} />, "Über AH PDF", "", () => s.set({ dialog: { type: "about" } }))}
    </div>
  );
}

async function saveCompressed() {
  const s = useApp.getState();
  const tab = s.active();
  if (!tab) return;
  const base = (tab.path ?? tab.sourcePath).replace(/\.[^./]+$/, "");
  const target = await window.ah.saveDialog(`${base}-komprimiert.pdf`);
  if (!target) return;
  const bytes = await engine.save(tab.id, "garbage=compact,compress,compress-images,compress-fonts");
  await window.ah.writeFile(target, bytes);
  s.toast("Komprimierte Kopie gespeichert", "success");
}

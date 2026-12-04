import { useEffect, useState } from "react";
import { FilePlus2, FileUp, LayoutGrid, List, X } from "lucide-react";
import type { RecentEntry } from "../global";
import { useApp } from "../store/store";
import { relativeTime } from "../util";
import { docIcon, openWithDialog } from "./HeaderBar";
import { SegThumb } from "./Glass";

const FORMATS = ["PDF", "DOCX", "XLSX", "PPTX", "ODT", "EPUB", "Bilder"];

const KIND_LABEL: Record<string, string> = {
  docx: "Word-Dokument", doc: "Word-Dokument", odt: "Textdokument", rtf: "RTF-Dokument", txt: "Textdatei",
  xlsx: "Tabelle", xls: "Tabelle", ods: "Tabelle", csv: "CSV-Tabelle", pptx: "Präsentation", ppt: "Präsentation",
  odp: "Präsentation", epub: "E-Book", png: "Bild", jpg: "Bild", jpeg: "Bild", tif: "Bild", tiff: "Bild",
};

export function badgeClass(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "b-pdf";
  if (["docx", "doc", "odt", "rtf", "txt"].includes(ext)) return "b-doc";
  if (["xlsx", "xls", "ods", "csv"].includes(ext)) return "b-sheet";
  if (["pptx", "ppt", "odp"].includes(ext)) return "b-slides";
  return "b-other";
}

export function Welcome() {
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [layout, setLayout] = useState<"grid" | "list">(() => (localStorage.getItem("recentLayout") as "grid" | "list") ?? "grid");
  const openPaths = useApp((s) => s.openPaths);

  useEffect(() => {
    window.ah.recentList().then(setRecent);
  }, []);
  useEffect(() => localStorage.setItem("recentLayout", layout), [layout]);

  async function remove(path: string) {
    await window.ah.recentRemove(path);
    setRecent((r) => r.filter((e) => e.path !== path));
  }

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <section className="dropzone">
          <div className="icon-tile">
            <FileUp size={22} />
          </div>
          <h1>Datei öffnen</h1>
          <p className="muted">Ziehe ein Dokument in dieses Fenster oder</p>
          <div className="row">
            <button className="btn primary lg" onClick={openWithDialog}>
              Dateien durchsuchen …
            </button>
            <button className="btn lg" onClick={() => useApp.getState().set({ dialog: { type: "new" } })}>
              <FilePlus2 size={16} /> Neues PDF
            </button>
          </div>
          <div className="formats">
            <span className="muted">Öffnet</span>
            {FORMATS.map((f) => (
              <span key={f} className="chip">
                {f}
              </span>
            ))}
          </div>
        </section>

        {recent.length > 0 && (
          <section className="recent">
            <div className="recent-head">
              <h2>Zuletzt geöffnet</h2>
              <span className="spacer" />
              <div className="segmented sm">
                <SegThumb dep={layout} />
                <button className={layout === "grid" ? "is-active" : ""} title="Raster" onClick={() => setLayout("grid")}>
                  <LayoutGrid size={14} />
                </button>
                <button className={layout === "list" ? "is-active" : ""} title="Liste" onClick={() => setLayout("list")}>
                  <List size={14} />
                </button>
              </div>
              <button
                className="btn sm flat"
                onClick={async () => {
                  for (const r of recent) await window.ah.recentRemove(r.path);
                  setRecent([]);
                }}
              >
                Liste leeren
              </button>
            </div>
            <div className={layout === "grid" ? "recent-grid" : "recent-list"}>
              {recent.map((r) => {
                const ext = r.name.split(".").pop()?.toLowerCase() ?? "";
                const Icon = docIcon(r.name);
                const meta = `${ext === "pdf" ? `${r.pages} ${r.pages === 1 ? "Seite" : "Seiten"}` : KIND_LABEL[ext] ?? ext.toUpperCase()} · ${relativeTime(r.openedAt)}`;
                return (
                  <div key={r.path} className="recent-item" role="button" tabIndex={0} title={r.path} onClick={() => openPaths([r.path])} onKeyDown={(e) => e.key === "Enter" && openPaths([r.path])}>
                    {layout === "grid" ? (
                      <div className="recent-thumb">
                        <span className={`badge ${badgeClass(r.name)}`}>{ext.toUpperCase()}</span>
                        {r.thumb ? <img src={r.thumb} alt="" /> : <Icon size={28} />}
                      </div>
                    ) : (
                      <span className={`badge ${badgeClass(r.name)}`}>{ext.toUpperCase()}</span>
                    )}
                    <div className="recent-text">
                      <span className="recent-name">{r.name}</span>
                      <span className="recent-meta">{meta}</span>
                    </div>
                    <button
                      className="icon-btn sm recent-remove"
                      title="Aus Liste entfernen"
                      onClick={(e) => {
                        e.stopPropagation();
                        remove(r.path);
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

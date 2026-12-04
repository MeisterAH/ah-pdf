import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, Menu } from "electron";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// GPU rasterization on Linux/X11 (notably NVIDIA's proprietary driver) makes partial repaints under
// backdrop-filter flicker, e.g. when hovering a button. Compositing stays on the GPU; only tile
// rasterization moves to the CPU. AH_GPU_RASTER=1 re-enables it.
if (process.platform === "linux" && !process.env.AH_GPU_RASTER) app.commandLine.appendSwitch("disable-gpu-rasterization");
const DEV_URL = process.env.VITE_DEV_SERVER_URL;

const PDF_EXT = [".pdf"];
const MUPDF_EXT = [".xps", ".oxps", ".epub", ".cbz", ".fb2", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".gif", ".webp", ".svg"];
const OFFICE_EXT = [
  ".docx", ".doc", ".odt", ".rtf", ".txt", ".md", ".html", ".htm",
  ".xlsx", ".xls", ".ods", ".csv",
  ".pptx", ".ppt", ".odp", ".odg",
];
const ALL_EXT = [...PDF_EXT, ...MUPDF_EXT, ...OFFICE_EXT];

const cacheDir = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "ahpdfviewer");
const dataFile = (name) => path.join(app.getPath("userData"), name);

/** @type {BrowserWindow | null} */
let win = null;
let forceClose = false;
const pendingOpen = [];

function fileArgs(argv) {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith("-") && a !== ".")
    .map((a) => (a.startsWith("file://") ? fileURLToPath(a) : path.resolve(a)))
    .filter((p) => existsSync(p));
}

if (process.env.AH_HEADLESS) app.setPath("userData", path.join(os.tmpdir(), "ahpdf-test-profile"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    const files = fileArgs(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (files.length) win.webContents.send("app:open-paths", files);
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 760,
    minHeight: 520,
    frame: false,
    show: false,
    title: "AH PDF",
    icon: path.join(__dirname, "../build/icon.png"),
    paintWhenInitiallyHidden: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1c1c1f" : "#fafafa",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: !process.env.AH_HEADLESS,
      offscreen: !!process.env.AH_HEADLESS,
    },
  });
  Menu.setApplicationMenu(null);
  // In test mode the window renders offscreen and is never shown (GNOME clamps off-screen windows into view).
  win.once("ready-to-show", () => !process.env.AH_HEADLESS && win?.show());
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, "../dist/index.html"));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url !== win?.webContents.getURL()) e.preventDefault();
  });
  win.on("close", (e) => {
    if (forceClose) return;
    e.preventDefault();
    win?.webContents.send("app:close-requested");
  });
  win.on("maximize", () => win?.webContents.send("win:maximized", true));
  win.on("unmaximize", () => win?.webContents.send("win:maximized", false));
  win.on("closed", () => (win = null));
}

nativeTheme.on("updated", () => win?.webContents.send("theme:changed", nativeTheme.shouldUseDarkColors));

function kindOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (PDF_EXT.includes(ext)) return "pdf";
  if (OFFICE_EXT.includes(ext)) return "office";
  return "mupdf";
}

function hasLibreOffice() {
  return ["/usr/bin/soffice", "/usr/bin/libreoffice", "/usr/local/bin/soffice"].find((p) => existsSync(p)) ?? null;
}

async function convertOffice(file) {
  const soffice = hasLibreOffice();
  if (!soffice) throw new Error("LibreOffice wurde nicht gefunden. Installiere es mit: sudo apt install libreoffice");
  const stat = await fs.stat(file);
  const key = createHash("sha1").update(`${file}|${stat.size}|${stat.mtimeMs}`).digest("hex");
  const outDir = path.join(cacheDir, "converted", key);
  const base = path.basename(file, path.extname(file));
  const outFile = path.join(outDir, `${base}.pdf`);
  if (existsSync(outFile)) return fs.readFile(outFile);
  await fs.mkdir(outDir, { recursive: true });
  // A private profile keeps headless conversion working while the user has LibreOffice open.
  const profile = pathToFileURL(path.join(cacheDir, "lo-profile")).href;
  await new Promise((resolve, reject) => {
    execFile(
      soffice,
      [`-env:UserInstallation=${profile}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", outDir, file],
      { timeout: 120_000 },
      (err, _stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(undefined)),
    );
  });
  if (!existsSync(outFile)) throw new Error("Die Konvertierung mit LibreOffice ist fehlgeschlagen.");
  return fs.readFile(outFile);
}

const fcMatch = (pattern) =>
  new Promise((resolve) =>
    execFile("fc-match", ["-f", "%{file}", pattern], { timeout: 5000 }, (err, out) => resolve(err ? "" : out.trim())),
  );

/**
 * Closest installed font for a PDF font name such as "ABCDEF+Calibri-BoldItalic" or "TimesNewRomanPSMT", via
 * fontconfig (which also knows metric-compatible substitutes like Carlito for Calibri). Returns null when
 * fontconfig only has its generic fallback to offer.
 */
async function matchFont(name, bold, italic) {
  const family = String(name)
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[-,].*$/, "")
    .replace(/(PSMT|PS|MT)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2");
  const style = `${bold ? ":bold" : ""}${italic ? ":italic" : ""}`;
  const [file, fallback] = await Promise.all([fcMatch(`${family}${style}`), fcMatch(`ahpdf-no-such-font${style}`)]);
  if (!file || file === fallback || !/\.(ttf|otf|ttc)$/i.test(file)) return null;
  return { file, bytes: new Uint8Array(await fs.readFile(file)) };
}

async function readDoc(file) {
  const kind = kindOf(file);
  const stat = await fs.stat(file);
  const bytes = kind === "office" ? await convertOffice(file) : await fs.readFile(file);
  return { path: file, name: path.basename(file), kind, size: stat.size, bytes: new Uint8Array(bytes) };
}

async function readJson(name, fallback) {
  try {
    return JSON.parse(await fs.readFile(dataFile(name), "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(name, value) {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(dataFile(name), JSON.stringify(value));
}

const openFilters = [
  { name: "Alle unterstützten Dateien", extensions: ALL_EXT.map((e) => e.slice(1)) },
  { name: "PDF", extensions: ["pdf"] },
  { name: "Office-Dokumente", extensions: OFFICE_EXT.map((e) => e.slice(1)) },
  { name: "E-Books, XPS und Bilder", extensions: MUPDF_EXT.map((e) => e.slice(1)) },
];

ipcMain.handle("file:open-dialog", async (_e, opts = {}) => {
  const res = await dialog.showOpenDialog(win, {
    title: opts.title ?? "Datei öffnen",
    properties: ["openFile", ...(opts.multi === false ? [] : ["multiSelections"])],
    filters: opts.imagesOnly ? [{ name: "Bilder", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] : openFilters,
  });
  return res.canceled ? [] : res.filePaths;
});

ipcMain.handle("file:read", (_e, file) => readDoc(file));
ipcMain.handle("file:read-raw", async (_e, file) => new Uint8Array(await fs.readFile(file)));

ipcMain.handle("file:save-dialog", async (_e, defaultPath) => {
  const res = await dialog.showSaveDialog(win, {
    title: "Speichern unter",
    defaultPath,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (res.canceled || !res.filePath) return null;
  return res.filePath.toLowerCase().endsWith(".pdf") ? res.filePath : `${res.filePath}.pdf`;
});

ipcMain.handle("file:write", async (_e, file, bytes) => {
  // Write atomically so a crash never leaves a truncated PDF behind.
  const tmp = `${file}.ahpdf-${process.pid}.tmp`;
  await fs.writeFile(tmp, bytes);
  await fs.rename(tmp, file);
  return true;
});

ipcMain.handle("file:show-in-folder", (_e, file) => shell.showItemInFolder(file));
ipcMain.handle("file:open-libreoffice", (_e, file) => {
  const lo = hasLibreOffice();
  if (!lo) return false;
  spawn(lo, [file], { detached: true, stdio: "ignore" }).unref();
  return true;
});
ipcMain.handle("app:has-libreoffice", () => !!hasLibreOffice());

ipcMain.handle("recent:list", async () => {
  const list = await readJson("recent.json", []);
  return list.filter((r) => existsSync(r.path));
});
ipcMain.handle("recent:add", async (_e, entry) => {
  const list = (await readJson("recent.json", [])).filter((r) => r.path !== entry.path);
  list.unshift({ ...entry, openedAt: Date.now() });
  await writeJson("recent.json", list.slice(0, 24));
  app.addRecentDocument(entry.path);
});
ipcMain.handle("recent:remove", async (_e, file) => {
  await writeJson("recent.json", (await readJson("recent.json", [])).filter((r) => r.path !== file));
});

ipcMain.handle("sig:list", () => readJson("signatures.json", []));
ipcMain.handle("sig:save", (_e, list) => writeJson("signatures.json", list));
ipcMain.handle("settings:get", () => readJson("settings.json", {}));
ipcMain.handle("settings:set", (_e, value) => writeJson("settings.json", value));

ipcMain.handle("theme:dark", () => nativeTheme.shouldUseDarkColors);
ipcMain.handle("app:initial-paths", () => pendingOpen.splice(0));
ipcMain.handle("app:user-name", () => os.userInfo().username);
ipcMain.handle("font:match", (_e, name, bold, italic) => matchFont(name, bold, italic));

ipcMain.on("win:minimize", () => win?.minimize());
ipcMain.on("win:toggle-maximize", () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
ipcMain.on("win:close", () => win?.close());
ipcMain.on("win:force-close", () => {
  forceClose = true;
  win?.close();
});
ipcMain.on("win:fullscreen", (_e, on) => win?.setFullScreen(on));
ipcMain.handle("win:is-maximized", () => !!win?.isMaximized());

app.whenReady().then(() => {
  pendingOpen.push(...fileArgs(process.argv));
  createWindow();
});

app.on("window-all-closed", () => app.quit());

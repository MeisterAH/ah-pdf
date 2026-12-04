const { contextBridge, ipcRenderer, webUtils } = require("electron");

const on = (channel) => (cb) => {
  const listener = (_e, ...args) => cb(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("ah", {
  openDialog: (opts) => ipcRenderer.invoke("file:open-dialog", opts),
  readDoc: (path) => ipcRenderer.invoke("file:read", path),
  readRaw: (path) => ipcRenderer.invoke("file:read-raw", path),
  saveDialog: (defaultPath) => ipcRenderer.invoke("file:save-dialog", defaultPath),
  writeFile: (path, bytes) => ipcRenderer.invoke("file:write", path, bytes),
  showInFolder: (path) => ipcRenderer.invoke("file:show-in-folder", path),
  openInLibreOffice: (path) => ipcRenderer.invoke("file:open-libreoffice", path),
  hasLibreOffice: () => ipcRenderer.invoke("app:has-libreoffice"),
  pathForFile: (file) => webUtils.getPathForFile(file),

  recentList: () => ipcRenderer.invoke("recent:list"),
  recentAdd: (entry) => ipcRenderer.invoke("recent:add", entry),
  recentRemove: (path) => ipcRenderer.invoke("recent:remove", path),
  signatures: () => ipcRenderer.invoke("sig:list"),
  saveSignatures: (list) => ipcRenderer.invoke("sig:save", list),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (v) => ipcRenderer.invoke("settings:set", v),
  userName: () => ipcRenderer.invoke("app:user-name"),
  matchFont: (name, bold, italic) => ipcRenderer.invoke("font:match", name, bold, italic),

  isDark: () => ipcRenderer.invoke("theme:dark"),
  onThemeChanged: on("theme:changed"),
  initialPaths: () => ipcRenderer.invoke("app:initial-paths"),
  onOpenPaths: on("app:open-paths"),
  onCloseRequested: on("app:close-requested"),

  minimize: () => ipcRenderer.send("win:minimize"),
  toggleMaximize: () => ipcRenderer.send("win:toggle-maximize"),
  close: () => ipcRenderer.send("win:close"),
  forceClose: () => ipcRenderer.send("win:force-close"),
  setFullscreen: (on) => ipcRenderer.send("win:fullscreen", on),
  isMaximized: () => ipcRenderer.invoke("win:is-maximized"),
  onMaximized: on("win:maximized"),
});

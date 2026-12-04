export interface OpenedFile {
  path: string;
  name: string;
  kind: "pdf" | "office" | "mupdf";
  size: number;
  bytes: Uint8Array;
}

export interface RecentEntry {
  path: string;
  name: string;
  kind: OpenedFile["kind"];
  pages: number;
  thumb?: string;
  openedAt?: number;
}

export interface SavedSignature {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface AhApi {
  openDialog(opts?: { title?: string; multi?: boolean; imagesOnly?: boolean }): Promise<string[]>;
  readDoc(path: string): Promise<OpenedFile>;
  readRaw(path: string): Promise<Uint8Array>;
  saveDialog(defaultPath: string): Promise<string | null>;
  writeFile(path: string, bytes: Uint8Array): Promise<boolean>;
  showInFolder(path: string): Promise<void>;
  openInLibreOffice(path: string): Promise<boolean>;
  hasLibreOffice(): Promise<boolean>;
  pathForFile(file: File): string;
  recentList(): Promise<RecentEntry[]>;
  recentAdd(entry: RecentEntry): Promise<void>;
  recentRemove(path: string): Promise<void>;
  signatures(): Promise<SavedSignature[]>;
  saveSignatures(list: SavedSignature[]): Promise<void>;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(v: Record<string, unknown>): Promise<void>;
  userName(): Promise<string>;
  matchFont(name: string, bold: boolean, italic: boolean): Promise<{ file: string; bytes: Uint8Array } | null>;
  isDark(): Promise<boolean>;
  onThemeChanged(cb: (dark: boolean) => void): () => void;
  initialPaths(): Promise<string[]>;
  onOpenPaths(cb: (paths: string[]) => void): () => void;
  onCloseRequested(cb: () => void): () => void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  forceClose(): void;
  setFullscreen(on: boolean): void;
  isMaximized(): Promise<boolean>;
  onMaximized(cb: (max: boolean) => void): () => void;
}

declare global {
  interface Window {
    ah: AhApi;
  }
}

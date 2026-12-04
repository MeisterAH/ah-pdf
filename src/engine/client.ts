// Promise-based RPC to the MuPDF worker. One worker serves all open documents.
import type { AnnotInfo, DocState, EditOp, FieldInfo, OutlineNode, Point, Quad, TextBlock } from "./types";

const worker = new Worker(new URL("./mupdf.worker.ts", import.meta.url), { type: "module" });
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

worker.onmessage = (e) => {
  const { id, result, error } = e.data;
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (error) p.reject(new Error(error));
  else p.resolve(result);
};

function call<T>(method: string, doc: string, ...args: unknown[]): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, method, doc, args });
  });
}

export const engine = {
  open: (doc: string, bytes: Uint8Array, name: string) =>
    call<{ needsPassword: boolean } & Partial<DocState>>("open", doc, bytes, name),
  authenticate: (doc: string, password: string) => call<DocState | null>("authenticate", doc, password),
  close: (doc: string) => call<void>("close", doc),
  blank: (width: number, height: number, pages: number) => call<Uint8Array>("blank", "", width, height, pages),
  compose: (parts: { bytes: Uint8Array; name: string }[]) => call<Uint8Array>("compose", "", parts),
  apply: (doc: string, op: EditOp) => call<DocState>("apply", doc, op),
  undo: (doc: string) => call<DocState>("undo", doc),
  redo: (doc: string) => call<DocState>("redo", doc),
  save: (doc: string, options?: string) => call<Uint8Array>("save", doc, options),
  textBlocks: (doc: string, page: number) => call<TextBlock[]>("textBlocks", doc, page),
  highlightQuads: (doc: string, page: number, from: Point, to: Point) => call<Quad[]>("highlightQuads", doc, page, from, to),
  search: (doc: string, needle: string) => call<{ page: number; quads: Quad[] }[]>("search", doc, needle),
  annotations: (doc: string) => call<AnnotInfo[]>("annotations", doc),
  fields: (doc: string, page: number) => call<FieldInfo[]>("fields", doc, page),
  outline: (doc: string) => call<OutlineNode[]>("outline", doc),
  extract: (doc: string, pages: number[]) => call<Uint8Array>("extract", doc, pages),
  metadata: (doc: string) => call<Record<string, string>>("metadata", doc),
};

/// <reference lib="webworker" />
import { EngineDoc, blankPdf, composePdf } from "./ops";

const docs = new Map<string, EngineDoc>();

type Req = { id: number; method: string; doc: string; args: any[] };

function get(id: string) {
  const d = docs.get(id);
  if (!d) throw new Error(`Unbekanntes Dokument ${id}`);
  return d;
}

const methods: Record<string, (doc: string, ...args: any[]) => unknown> = {
  open(doc, bytes: Uint8Array, name: string) {
    const d = new EngineDoc(bytes, name);
    docs.set(doc, d);
    return { needsPassword: d.needsPassword(), ...(d.needsPassword() ? {} : d.state()) };
  },
  authenticate(doc, password: string) {
    const d = get(doc);
    return d.authenticate(password) ? d.state() : null;
  },
  close(doc) {
    docs.delete(doc);
  },
  blank: (_doc, width: number, height: number, pages: number) => blankPdf(width, height, pages),
  compose: (_doc, parts: { bytes: Uint8Array; name: string }[]) => composePdf(parts),
  apply: (doc, op) => get(doc).apply(op),
  undo: (doc) => get(doc).undo(),
  redo: (doc) => get(doc).redo(),
  save: (doc, options?: string) => get(doc).saveBytes(options),
  textBlocks: (doc, page: number) => get(doc).textBlocks(page),
  highlightQuads: (doc, page: number, from, to) => get(doc).highlightQuads(page, from, to),
  search: (doc, needle: string) => get(doc).search(needle),
  annotations: (doc) => get(doc).annotations(),
  fields: (doc, page: number) => get(doc).fields(page),
  outline: (doc) => get(doc).outline(),
  extract: (doc, pages: number[]) => get(doc).extract(pages),
  metadata: (doc) => get(doc).metadata(),
};

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, method, doc, args } = e.data;
  try {
    const result = methods[method](doc, ...args);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

// Document editing engine on top of MuPDF. Runs inside a Web Worker in the app and directly in Node for tests.
import * as mupdf from "mupdf";
import type {
  AnnotInfo, AnnotSpec, DocState, EditOp, FieldInfo, FontFamily, OutlineNode, Point, Quad, Rect, RGB, TextBlock,
} from "./types";
import { PdfFontEncoder, winAnsi } from "./fontenc";

const MAX_UNDO = 40;
const AUTHOR = "AH PDF";

function pdfString(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = winAnsi(ch) < 0 ? 0x3f : winAnsi(ch);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += "\\" + ch;
    else if (code >= 0x20 && code < 0x7f) out += String.fromCharCode(code);
    else out += "\\" + code.toString(8).padStart(3, "0");
  }
  return out;
}

const BASE14: Record<FontFamily, [string, string, string, string]> = {
  serif: ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"],
  sans: ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"],
  mono: ["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"],
};

export function isPdfBytes(bytes: Uint8Array): boolean {
  // %PDF may be preceded by junk; scan the first KB like most readers do.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

function toPdf(bytes: Uint8Array, name: string): mupdf.PDFDocument {
  if (isPdfBytes(bytes)) return new mupdf.PDFDocument(bytes);
  const src = mupdf.Document.openDocument(bytes, name);
  const pdf = src.asPDF();
  if (pdf) return pdf;
  // XPS, EPUB, CBZ, images, ...: re-render through the PDF writer so the rest of the app only deals with PDF.
  const buf = new mupdf.Buffer();
  const writer = new mupdf.DocumentWriter(buf, "pdf", "");
  const n = src.countPages();
  for (let i = 0; i < n; i++) {
    const page = src.loadPage(i);
    const dev = writer.beginPage(page.getBounds());
    page.run(dev, mupdf.Matrix.identity);
    writer.endPage();
  }
  writer.close();
  return new mupdf.PDFDocument(buf);
}

/** Font name without the "ABCDEF+" subset prefix. */
const cleanFontName = (name: string) => name.replace(/^[A-Z]{6}\+/, "");

function styleOf(font: mupdf.Font): { name: string; family: FontFamily; bold: boolean; italic: boolean } {
  const name = cleanFontName(font.getName());
  const n = name.toLowerCase();
  let family: FontFamily;
  if (font.isMono() || /mono|courier|consol|menlo|code/.test(n)) family = "mono";
  else if (/sans|arial|helvetica|verdana|calibri|carlito|segoe|roboto|inter|dejavu|tahoma|trebuchet|lato|open|noto ?sans|ubuntu|cantarell|frutiger|myriad|futura|gill|franklin|aptos/.test(n)) family = "sans";
  else if (/times|roman|serif|georgia|garamond|cambria|caladea|book|minion|palatino|caslon|baskerville|charter|bodoni/.test(n)) family = "serif";
  else family = font.isSerif() ? "serif" : "sans";
  return {
    name,
    family,
    bold: font.isBold() || /bold|black|heavy|semibold|demi|[-,]bd\b/.test(n),
    italic: font.isItalic() || /italic|oblique|[-,]it\b/.test(n),
  };
}

interface StChar {
  c: string;
  origin: Point;
  font: mupdf.Font;
  size: number;
  quad: Quad;
  color: mupdf.Color;
}
interface StLine {
  bbox: Rect;
  chars: StChar[];
}

/** Most frequent value by weight. */
function dominant<T>(items: [T, number][], key: (t: T) => string): T | undefined {
  const tally = new Map<string, { item: T; w: number }>();
  for (const [item, w] of items) {
    const k = key(item);
    const e = tally.get(k);
    if (e) e.w += w;
    else tally.set(k, { item, w });
  }
  let best: { item: T; w: number } | undefined;
  for (const e of tally.values()) if (!best || e.w > best.w) best = e;
  return best?.item;
}

const lineStyle = (l: StLine) =>
  dominant(
    l.chars.filter((ch) => ch.c.trim()).map((ch): [StChar, number] => [ch, 1]),
    (ch) => `${cleanFontName(ch.font.getName())}|${Math.round(ch.size * 2) / 2}`,
  );
const styleKey = (ch: StChar | undefined) => (ch ? `${cleanFontName(ch.font.getName())}|${Math.round(ch.size * 2) / 2}` : "");


function colorOf(c: mupdf.AnnotColor): RGB | null {
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 1) return [c[0], c[0], c[0]];
  if (c.length === 4) return [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
  return null;
}

/** A new, empty PDF with `pages` pages of `width` × `height` points. */
export function blankPdf(width: number, height: number, pages: number): Uint8Array {
  const doc = new mupdf.PDFDocument();
  for (let i = 0; i < pages; i++) doc.insertPage(-1, doc.addPage([0, 0, width, height], 0, {}, ""));
  return doc.saveToBuffer("compress").asUint8Array().slice();
}

/** A new PDF made of all pages of the given files (PDFs, images, or anything else MuPDF opens). */
export function composePdf(parts: { bytes: Uint8Array; name: string }[]): Uint8Array {
  const doc = new mupdf.PDFDocument();
  for (const part of parts) {
    const src = toPdf(part.bytes, part.name);
    const map = doc.newGraftMap(); // a graft map is tied to one source document
    for (let i = 0; i < src.countPages(); i++) map.graftPage(-1, src, i);
  }
  return doc.saveToBuffer("compress").asUint8Array().slice();
}

export class EngineDoc {
  private doc: mupdf.PDFDocument;
  private undoStack: Uint8Array[] = [];
  private redoStack: Uint8Array[] = [];
  private stextCache = new Map<number, mupdf.StructuredText>();
  /** Set once a whole font file was embedded; saving then subsets fonts to keep the file small. */
  private fullFonts = false;

  constructor(bytes: Uint8Array, name: string) {
    this.doc = toPdf(bytes, name);
  }

  get pageCount() {
    return this.doc.countPages();
  }

  needsPassword() {
    return this.doc.needsPassword();
  }

  authenticate(password: string) {
    return this.doc.authenticatePassword(password) !== 0;
  }

  bytes(options = "compress"): Uint8Array {
    return this.doc.saveToBuffer(options).asUint8Array().slice();
  }

  /** Bytes for writing to disk. */
  saveBytes(options = "garbage,compress"): Uint8Array {
    const bytes = this.bytes(options);
    if (!this.fullFonts) return bytes;
    try {
      // Subset a copy so later edits can still use every glyph of the embedded fonts.
      const copy = new mupdf.PDFDocument(bytes);
      copy.subsetFonts();
      return copy.saveToBuffer(options).asUint8Array().slice();
    } catch {
      return bytes;
    }
  }

  state(): DocState {
    return { bytes: this.bytes(), pageCount: this.pageCount, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 };
  }

  private reload(bytes: Uint8Array) {
    this.doc = new mupdf.PDFDocument(bytes);
    this.stextCache.clear();
  }

  undo(): DocState {
    const prev = this.undoStack.pop();
    if (prev) {
      this.redoStack.push(this.bytes());
      this.reload(prev);
    }
    return this.state();
  }

  redo(): DocState {
    const next = this.redoStack.pop();
    if (next) {
      this.undoStack.push(this.bytes());
      this.reload(next);
    }
    return this.state();
  }

  apply(op: EditOp): DocState {
    const snapshot = this.bytes();
    try {
      this.run(op);
    } catch (e) {
      this.reload(snapshot);
      throw e;
    }
    this.undoStack.push(snapshot);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.stextCache.clear();
    // Round-trip through bytes so in-memory state always matches what pdf.js renders.
    const state = this.state();
    this.reload(state.bytes);
    return state;
  }

  private run(op: EditOp) {
    const doc = this.doc;
    switch (op.kind) {
      case "rotatePages":
        for (const i of op.pages) {
          const obj = doc.loadPage(i).getObject();
          const cur = obj.getInheritable("Rotate");
          const deg = cur.isNull() ? 0 : cur.asNumber();
          obj.put("Rotate", (((deg + op.delta) % 360) + 360) % 360);
        }
        break;
      case "deletePages":
        if (op.pages.length >= this.pageCount) throw new Error("Ein Dokument muss mindestens eine Seite behalten.");
        for (const i of [...op.pages].sort((a, b) => b - a)) doc.deletePage(i);
        break;
      case "reorderPages":
        doc.rearrangePages(op.order);
        break;
      case "insertPdf": {
        const src = toPdf(op.bytes, op.name);
        const map = doc.newGraftMap();
        const n = src.countPages();
        for (let i = 0; i < n; i++) map.graftPage(op.at + i, src, i);
        break;
      }
      case "insertBlank": {
        const ref = doc.loadPage(Math.min(Math.max(op.at - 1, 0), this.pageCount - 1));
        const [x0, y0, x1, y1] = ref.getBounds();
        const obj = doc.addPage([0, 0, x1 - x0, y1 - y0], 0, {}, "");
        doc.insertPage(op.at, obj);
        break;
      }
      case "addAnnot":
        this.addAnnot(op.page, op.annot);
        break;
      case "deleteAnnot": {
        const page = doc.loadPage(op.page);
        page.deleteAnnotation(page.getAnnotations()[op.index]);
        break;
      }
      case "moveAnnot": {
        const annot = doc.loadPage(op.page).getAnnotations()[op.index];
        if (annot.hasRect()) annot.setRect(op.rect);
        annot.setModificationDate(new Date());
        annot.update();
        break;
      }
      case "setAnnotContents": {
        const annot = doc.loadPage(op.page).getAnnotations()[op.index];
        annot.setContents(op.contents);
        annot.update();
        break;
      }
      case "addImage": {
        const page = doc.loadPage(op.page);
        const annot = page.createAnnotation("Stamp");
        annot.setRect(op.rect);
        annot.setStampImage(new mupdf.Image(op.image));
        annot.setAuthor(AUTHOR);
        annot.update();
        break;
      }
      case "replaceText":
        this.replaceText(op);
        break;
      case "setField": {
        const w = doc.loadPage(op.page).getWidgets()[op.index];
        if (typeof op.value === "boolean") {
          const on = w.getValue() !== "Off" && w.getValue() !== "";
          if (on !== op.value) w.toggle();
        } else if (w.isChoice()) w.setChoiceValue(op.value);
        else w.setTextValue(op.value);
        w.update();
        break;
      }
    }
  }

  private addAnnot(pageIndex: number, spec: AnnotSpec) {
    const page = this.doc.loadPage(pageIndex);
    const annot = page.createAnnotation(spec.type);
    annot.setAuthor(AUTHOR);
    // For FreeText /C is the background fill, so text color goes into the default appearance only.
    if (spec.type !== "FreeText") annot.setColor(spec.color);
    switch (spec.type) {
      case "Highlight":
      case "Underline":
      case "StrikeOut": {
        const quads = this.stext(pageIndex).highlight(spec.from, spec.to) as Quad[];
        if (!quads.length) {
          page.deleteAnnotation(annot);
          throw new Error("Kein Text in der Auswahl.");
        }
        annot.setQuadPoints(quads);
        break;
      }
      case "Ink":
        annot.setInkList(spec.paths);
        annot.setBorderWidth(spec.width);
        break;
      case "Square":
      case "Circle":
        annot.setRect(spec.rect);
        annot.setBorderWidth(spec.width);
        break;
      case "Line":
        annot.setLine(spec.a, spec.b);
        annot.setBorderWidth(spec.width);
        if (spec.arrow) {
          annot.setLineEndingStyles("None", "ClosedArrow");
          annot.setInteriorColor(spec.color);
        }
        break;
      case "Text":
        annot.setRect([spec.point[0], spec.point[1], spec.point[0] + 20, spec.point[1] + 20]);
        annot.setContents(spec.contents);
        annot.setIcon("Comment");
        break;
      case "FreeText":
        annot.setRect(spec.rect);
        annot.setDefaultAppearance("Helv", spec.fontSize, spec.color);
        annot.setContents(spec.contents);
        annot.setBorderWidth(0);
        break;
    }
    annot.update();
  }

  private replaceText(op: Extract<EditOp, { kind: "replaceText" }>) {
    const doc = this.doc;
    const page = doc.loadPage(op.page);
    const [x0, y0, x1, y1] = op.rect;
    // Look at the text we are about to replace: its font, first baseline and line spacing.
    const inside = (ch: StChar) => {
      const cx = (ch.quad[0] + ch.quad[6]) / 2;
      const cy = (ch.quad[1] + ch.quad[7]) / 2;
      return cx >= x0 - 1 && cx <= x1 + 1 && cy >= y0 - 1 && cy <= y1 + 1;
    };
    const old = op.insert ? [] : this.stLines(op.page).flat().map((l) => l.chars.filter((ch) => inside(ch) && ch.c.trim())).filter((l) => l.length);
    const oldChars = old.flat();
    const oldFont = dominant(oldChars.map((ch): [mupdf.Font, number] => [ch.font, 1]), (f) => f.getName());

    // Look the font up before redacting: redaction drops resources that are no longer used.
    let enc: PdfFontEncoder | null = null;
    const sameStyle = oldFont && styleOf(oldFont).bold === op.bold && styleOf(oldFont).italic === op.italic;
    if (op.family === "original" && oldFont && sameStyle) {
      const name = oldFont.getName();
      const seen = new Set(this.stLines(op.page).flat().flatMap((l) => l.chars).filter((ch) => ch.font.getName() === name).map((ch) => ch.c));
      enc = PdfFontEncoder.find(page.getObject().getInheritable("Resources"), name, seen);
    }

    if (!op.insert) {
      const redact = page.createAnnotation("Redact");
      redact.setRect([x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5]);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    }
    if (!op.text.trim()) return;

    const size = op.fontSize;
    const pageObj = page.getObject();
    let res = pageObj.getInheritable("Resources");
    if (res.isNull()) {
      res = doc.newDictionary();
      pageObj.put("Resources", res);
    }
    let fonts = res.get("Font");
    if (fonts.isNull()) {
      fonts = doc.newDictionary();
      res.put("Font", fonts);
    }
    let n = 1;
    while (!fonts.get(`AHF${n}`).isNull()) n++;
    const key = `AHF${n}`;

    // Prefer the font that is already in the PDF; it only works if the (often subset) font has every glyph.
    let width: (s: string) => number = () => 0;
    let show: (s: string) => string = () => "";
    let done = false;
    const embed = (font: mupdf.Font) => {
      const chars = [...new Set(op.text.replace(/\s/g, ""))];
      if (!chars.every((ch) => font.encodeCharacter(ch) > 0)) return false;
      try {
        fonts.put(key, doc.addFont(font));
      } catch {
        return false; // e.g. Type 3 fonts
      }
      const g = (ch: string) => font.encodeCharacter(ch);
      width = (s) => [...s].reduce((w, ch) => w + font.advanceGlyph(g(ch)), 0) * size;
      show = (s) => `<${[...s].map((ch) => g(ch).toString(16).padStart(4, "0")).join("")}> Tj`;
      this.fullFonts = true;
      return true;
    };
    if (enc?.canEncode(op.text)) {
      const e = enc;
      fonts.put(key, e.ref);
      width = (s) => [...s].reduce((w, ch) => w + e.width(ch), 0) * size;
      show = (s) => e.show(s);
      done = true;
    }
    if (!done && op.family === "original" && op.fontFile) done = embed(new mupdf.Font("custom", op.fontFile));
    // A non-subset original font has a real Unicode cmap and can be embedded again as a whole.
    if (!done && op.family === "original" && oldFont && sameStyle) done = embed(oldFont);
    if (!done) {
      const st: { family: FontFamily; bold: boolean; italic: boolean } =
        { family: op.family !== "original" ? op.family : oldFont ? styleOf(oldFont).family : "sans", bold: op.bold, italic: op.italic };
      const font = new mupdf.Font(BASE14[st.family][(st.bold ? 1 : 0) + (st.italic ? 2 : 0)]);
      fonts.put(key, doc.addSimpleFont(font, "Latin"));
      width = (s) => [...s].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)), 0) * size;
      show = (s) => `(${pdfString(s)}) Tj`;
    }

    const startX = old.length ? Math.min(...old[0].map((ch) => ch.origin[0])) : x0;
    const firstBase = old.length ? old[0][0].origin[1] : y0 + size * 0.85;
    const gaps = old.slice(1).map((l, i) => l[0].origin[1] - old[i][0].origin[1]).filter((g) => g > size * 0.8);
    const lead = gaps.length ? Math.min(...gaps) : size * 1.2;
    const maxW = Math.max(x1 - startX + 1, size * 4);
    const lines: string[] = [];
    for (const para of op.text.split("\n")) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        if (line && width(line + word) > maxW && word.trim()) {
          lines.push(line.trimEnd());
          line = word.trimStart();
        } else line += word;
      }
      lines.push(line.trimEnd());
    }

    // Our coordinates are in MuPDF page space; content streams need PDF user space.
    const inv = mupdf.Matrix.invert(page.getTransform());
    const map = ([x, y]: Point): Point => [inv[0] * x + inv[2] * y + inv[4], inv[1] * x + inv[3] * y + inv[5]];
    const [r, g, b] = op.color;
    let cs = `q BT /${key} ${size} Tf ${r} ${g} ${b} rg\n`;
    lines.forEach((text, i) => {
      const [px, py] = map([startX, firstBase + i * lead]);
      // Rotation-aware text matrix: derive direction from the page transform.
      const [a, bb] = [inv[0], inv[1]];
      const [c, d] = [-inv[2], -inv[3]];
      cs += `${a} ${bb} ${c} ${d} ${px.toFixed(3)} ${py.toFixed(3)} Tm ${show(text.replace(/\s/g, " "))}\n`;
    });
    cs += "ET Q";

    const arr = doc.newArray();
    arr.push(doc.addStream("q", {}));
    const contents = pageObj.get("Contents");
    if (contents.isArray()) contents.forEach((v) => arr.push(v));
    else if (!contents.isNull()) arr.push(contents);
    arr.push(doc.addStream("Q", {}));
    arr.push(doc.addStream(cs, {}));
    pageObj.put("Contents", arr);
  }

  private stext(pageIndex: number): mupdf.StructuredText {
    let st = this.stextCache.get(pageIndex);
    if (!st) {
      st = this.doc.loadPage(pageIndex).toStructuredText("preserve-whitespace");
      this.stextCache.set(pageIndex, st);
    }
    return st;
  }

  /** Text blocks as lines of characters, with the font object of every character. */
  private stLines(pageIndex: number): StLine[][] {
    const blocks: StLine[][] = [];
    let block: StLine[] = [];
    let line: StLine | null = null;
    this.stext(pageIndex).walk({
      beginTextBlock: () => (block = []),
      beginLine: (bbox) => {
        line = { bbox: bbox as Rect, chars: [] };
        block.push(line);
      },
      onChar: (c, origin, font, size, quad, color) => line?.chars.push({ c, origin: origin as Point, font, size, quad: quad as Quad, color }),
      endTextBlock: () => blocks.push(block),
    });
    return blocks;
  }

  highlightQuads(pageIndex: number, from: Point, to: Point): Quad[] {
    return this.stext(pageIndex).highlight(from, to) as Quad[];
  }

  textBlocks(pageIndex: number): TextBlock[] {
    const out: TextBlock[] = [];
    for (const lines of this.stLines(pageIndex)) {
      // MuPDF often merges a heading with the paragraph below it; split wherever font or size changes.
      const groups: StLine[][] = [];
      let prev = "";
      for (const l of lines) {
        const key = styleKey(lineStyle(l));
        if (!key) continue;
        if (key !== prev || !groups.length) groups.push([]);
        groups[groups.length - 1].push(l);
        prev = key;
      }
      for (const group of groups) {
        const chars = group.flatMap((l) => l.chars).filter((ch) => ch.c.trim());
        const main = dominant(chars.map((ch): [StChar, number] => [ch, 1]), styleKey)!;
        const text = group
          .map((l) => l.chars.map((ch) => ch.c).join("").trim())
          .reduce((acc, t) => (!acc ? t : acc.endsWith("-") ? acc.slice(0, -1) + t : `${acc} ${t}`), "");
        if (!text.trim()) continue;
        const st = styleOf(main.font);
        const color = dominant(chars.map((ch): [mupdf.Color, number] => [ch.color, 1]), (c) => c.join(","));
        out.push({
          bbox: [
            Math.min(...group.map((l) => l.bbox[0])), Math.min(...group.map((l) => l.bbox[1])),
            Math.max(...group.map((l) => l.bbox[2])), Math.max(...group.map((l) => l.bbox[3])),
          ],
          text,
          lines: group.map((l) => ({ bbox: l.bbox, text: l.chars.map((ch) => ch.c).join(""), size: lineStyle(l)?.size ?? main.size })),
          fontSize: Math.round(main.size * 10) / 10,
          family: st.family,
          fontName: st.name,
          bold: st.bold,
          italic: st.italic,
          color: (color && colorOf(color)) ?? [0, 0, 0],
        });
      }
    }
    return out;
  }

  search(needle: string): { page: number; quads: Quad[] }[] {
    const hits: { page: number; quads: Quad[] }[] = [];
    if (!needle) return hits;
    for (let i = 0; i < this.pageCount; i++) {
      for (const hit of this.stext(i).search(needle, "ignore-case") as Quad[][]) hits.push({ page: i, quads: hit });
    }
    return hits;
  }

  annotations(): AnnotInfo[] {
    const out: AnnotInfo[] = [];
    for (let p = 0; p < this.pageCount; p++) {
      this.doc.loadPage(p).getAnnotations().forEach((a, index) => {
        const type = a.getType();
        if (type === "Popup" || type === "Link" || type === "Widget") return;
        let modified = 0;
        try {
          modified = a.getModificationDate().getTime();
        } catch {
          /* missing date */
        }
        out.push({
          page: p, index, type, rect: a.getBounds() as Rect, contents: a.getContents() ?? "",
          color: colorOf(a.getColor()), author: a.hasAuthor() ? a.getAuthor() : "", modified,
        });
      });
    }
    return out;
  }

  fields(pageIndex: number): FieldInfo[] {
    return this.doc.loadPage(pageIndex).getWidgets().map((w, index) => ({
      index,
      rect: w.getBounds() as Rect,
      type: w.getFieldType(),
      name: w.getName(),
      value: w.getValue(),
      options: w.isChoice() ? w.getOptions() : [],
      multiline: w.isText() && w.isMultiline(),
      readOnly: w.isReadOnly(),
    }));
  }

  outline(): OutlineNode[] {
    const conv = (items: any[] | null | undefined): OutlineNode[] =>
      (items ?? []).map((it) => ({ title: it.title ?? "", page: typeof it.page === "number" ? it.page : null, children: conv(it.down) }));
    try {
      return conv(this.doc.loadOutline());
    } catch {
      return [];
    }
  }

  extract(pages: number[]): Uint8Array {
    const out = new mupdf.PDFDocument();
    const map = out.newGraftMap();
    pages.forEach((p, i) => map.graftPage(i, this.doc, p));
    return out.saveToBuffer("garbage,compress").asUint8Array().slice();
  }

  metadata(): Record<string, string> {
    const keys = ["format", "encryption", "info:Title", "info:Author", "info:Subject", "info:Creator", "info:Producer", "info:CreationDate", "info:ModDate"];
    const meta: Record<string, string> = {};
    for (const k of keys) meta[k] = this.doc.getMetaData(k) ?? "";
    return meta;
  }
}

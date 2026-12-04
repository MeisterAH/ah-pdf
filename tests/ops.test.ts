import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { EngineDoc, blankPdf, composePdf } from "../src/engine/ops";

const sample = () => new EngineDoc(new Uint8Array(readFileSync("test-fixtures/sample.pdf")), "sample.pdf");
const pageText = (bytes: Uint8Array, i: number) =>
  new mupdf.PDFDocument(bytes).loadPage(i).toStructuredText("").asText();

describe("EngineDoc", () => {
  it("rotates, deletes and reorders pages with undo", () => {
    const d = sample();
    expect(d.pageCount).toBe(3);
    let s = d.apply({ kind: "rotatePages", pages: [0], delta: 90 });
    expect(new mupdf.PDFDocument(s.bytes).loadPage(0).getObject().getInheritable("Rotate").asNumber()).toBe(90);
    s = d.apply({ kind: "deletePages", pages: [1] });
    expect(s.pageCount).toBe(2);
    s = d.apply({ kind: "reorderPages", order: [1, 0] });
    expect(pageText(s.bytes, 0)).toContain("Page three");
    s = d.undo();
    s = d.undo();
    expect(s.pageCount).toBe(3);
    expect(s.canRedo).toBe(true);
  });

  it("merges, inserts blank pages and extracts", () => {
    const d = sample();
    const s = d.apply({ kind: "insertPdf", at: 3, bytes: new Uint8Array(readFileSync("test-fixtures/sample.pdf")), name: "x.pdf" });
    expect(s.pageCount).toBe(6);
    expect(d.apply({ kind: "insertBlank", at: 0 }).pageCount).toBe(7);
    const ex = d.extract([1, 2]);
    expect(new mupdf.PDFDocument(ex).countPages()).toBe(2);
  });

  it("writes annotations that survive a save", () => {
    const d = sample();
    const [b] = d.textBlocks(0);
    d.apply({ kind: "addAnnot", page: 0, annot: { type: "Highlight", from: [b.bbox[0] + 1, b.bbox[1] + 2], to: [b.bbox[2] - 1, b.bbox[3] - 2], color: [1, 0.85, 0.2] } });
    d.apply({ kind: "addAnnot", page: 0, annot: { type: "Ink", paths: [[[100, 300], [150, 320], [200, 300]]], color: [1, 0, 0], width: 2 } });
    d.apply({ kind: "addAnnot", page: 0, annot: { type: "FreeText", rect: [100, 400, 300, 430], contents: "Hallo Welt", fontSize: 14, color: [0, 0, 1] } });
    d.apply({ kind: "addAnnot", page: 0, annot: { type: "Text", point: [500, 100], contents: "Notiz", color: [1, 0.8, 0] } });
    const types = d.annotations().map((a) => a.type).sort();
    expect(types).toEqual(["FreeText", "Highlight", "Ink", "Text"]);
    const s = d.apply({ kind: "deleteAnnot", page: 0, index: 1 });
    expect(new EngineDoc(s.bytes, "a.pdf").annotations()).toHaveLength(3);
  });

  it("replaces existing text", () => {
    const d = sample();
    const block = d.textBlocks(0).find((b) => b.text.startsWith("This is the first"))!;
    expect(block).toBeTruthy();
    const s = d.apply({ kind: "replaceText", page: 0, rect: block.bbox, text: "Neuer Absatz – äöü ß (geändert)", fontSize: block.fontSize, family: block.family, bold: false, italic: false, color: [0, 0, 0] });
    const text = pageText(s.bytes, 0);
    expect(text).toContain("Neuer Absatz – äöü ß (geändert)");
    expect(text).not.toContain("This is the first");
    expect(text).toContain("Second paragraph");
  });

  it("detects font, size and colour per block and keeps headings separate", () => {
    const d = new EngineDoc(new Uint8Array(readFileSync("test-fixtures/fonts.pdf")), "fonts.pdf");
    const [h, p, b] = d.textBlocks(0);
    expect(h).toMatchObject({ text: "Große Überschrift", fontSize: 24, family: "serif", bold: true, fontName: "LiberationSerif-Bold" });
    expect(p).toMatchObject({ fontSize: 11, family: "sans", bold: false, fontName: "LiberationSans" });
    expect(p.color.map((c) => Math.round(c * 255))).toEqual([26, 76, 156]);
    expect(b).toMatchObject({ text: "Fetter Absatz", bold: true });
  });

  it("re-sets text in the original embedded font when the subset has all glyphs", () => {
    const d = new EngineDoc(new Uint8Array(readFileSync("test-fixtures/fonts.pdf")), "fonts.pdf");
    const p = d.textBlocks(0)[1];
    d.apply({ kind: "replaceText", page: 0, rect: p.bbox, text: p.text.replace("normaler", "neuer"), fontSize: p.fontSize, family: "original", bold: false, italic: false, color: p.color });
    const after = d.textBlocks(0).find((x) => x.text.includes("neuer"))!;
    expect(after).toMatchObject({ fontName: "LiberationSans", fontSize: 11, bold: false });
    expect(after.bbox[1]).toBeCloseTo(p.bbox[1], 0);
  });

  it("falls back to an installed font, then Base14, when the subset lacks a glyph", () => {
    const sys = "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf";
    const d = new EngineDoc(new Uint8Array(readFileSync("test-fixtures/fonts.pdf")), "fonts.pdf");
    const p = d.textBlocks(0)[1];
    const op = { kind: "replaceText" as const, page: 0, rect: p.bbox, text: "Ganz neuer Text: xyz", fontSize: 11, family: "original" as const, bold: false, italic: false, color: p.color };
    d.apply(existsSync(sys) ? { ...op, fontFile: new Uint8Array(readFileSync(sys)) } : op);
    const after = d.textBlocks(0).find((x) => x.text.includes("Ganz neuer"))!;
    expect(after.fontName).toMatch(existsSync(sys) ? /LiberationSans/ : /Helvetica/);
    const saved = new mupdf.PDFDocument(d.saveBytes());
    expect(saved.loadPage(0).toStructuredText("").asText()).toContain("Ganz neuer Text: xyz");
  });

  it("inserts new text and creates blank documents", () => {
    const d = new EngineDoc(blankPdf(595, 842, 2), "neu.pdf");
    expect(d.pageCount).toBe(2);
    const s = d.apply({ kind: "replaceText", page: 1, rect: [72, 72, 523, 100], text: "Hallo neues PDF", fontSize: 14, family: "sans", bold: true, italic: false, color: [0, 0, 0], insert: true });
    expect(pageText(s.bytes, 1)).toContain("Hallo neues PDF");
    expect(d.textBlocks(1)[0]).toMatchObject({ fontSize: 14, bold: true });
    const merged = composePdf([
      { bytes: new Uint8Array(readFileSync("test-fixtures/sample.pdf")), name: "a.pdf" },
      { bytes: blankPdf(300, 300, 1), name: "b.pdf" },
    ]);
    expect(new mupdf.PDFDocument(merged).countPages()).toBe(4);
  });

  it("searches and lists outline", () => {
    const d = sample();
    expect(d.search("content").map((h) => h.page)).toEqual([1, 2]);
    expect(Array.isArray(d.outline())).toBe(true);
  });

  it("opens images as documents", () => {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 30], false);
    pix.clear(200);
    const d = new EngineDoc(pix.asPNG(), "img.png");
    expect(d.pageCount).toBe(1);
  });
});

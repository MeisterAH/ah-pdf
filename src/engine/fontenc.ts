// Writing new text with a font that is already embedded in the PDF. Subset fonts usually carry no usable Unicode
// cmap of their own, so characters are mapped back to character codes through the font's ToUnicode CMap or its
// WinAnsi encoding, and widths come from the font dictionary.
import * as mupdf from "mupdf";

const WINANSI_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** WinAnsi code for a character, or -1 when it has none. */
export function winAnsi(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 0x20 && cp < 0x7f) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return WINANSI_EXTRA[cp] ?? -1;
}

const utf16 = (h: string) => {
  let s = "";
  for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
  return s;
};

/** Inverts a ToUnicode CMap: text → character code. */
function parseToUnicode(cmap: string): { map: Map<string, number>; bytes: number } {
  const map = new Map<string, number>();
  const range = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(cmap);
  let bytes = range ? range[1].length / 2 : 0;
  const add = (code: number, text: string) => {
    if (text && !map.has(text)) map.set(text, code);
  };
  for (const [, body] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      bytes ||= src.length / 2;
      add(parseInt(src, 16), utf16(dst));
    }
  }
  for (const [, body] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, lo, hi, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      bytes ||= lo.length / 2;
      const a = parseInt(lo, 16);
      const b = Math.min(parseInt(hi, 16), a + 0xffff);
      if (dst.startsWith("[")) {
        [...dst.matchAll(/<([0-9a-fA-F]*)>/g)].forEach(([, d], i) => a + i <= b && add(a + i, utf16(d)));
      } else {
        const base = dst.slice(1, -1);
        const head = base.slice(0, -4);
        const last = parseInt(base.slice(-4) || "0", 16);
        for (let c = a; c <= b; c++) add(c, utf16(head + (last + c - a).toString(16).padStart(4, "0")));
      }
    }
  }
  return { map, bytes: bytes || 1 };
}

const names = (font: mupdf.PDFObject) => {
  const out = [font.get("BaseFont"), font.get("DescendantFonts", 0, "BaseFont"), font.get("FontDescriptor", "FontName"), font.get("DescendantFonts", 0, "FontDescriptor", "FontName")];
  return out.filter((o) => o.isName()).map((o) => o.asName().replace(/-Identity-[HV]$/, ""));
};

export class PdfFontEncoder {
  private toCode: (ch: string) => number;
  private widths = new Map<number, number>();
  private defaultWidth: number;
  private bytes: number;

  private constructor(readonly ref: mupdf.PDFObject, private seen: Set<string>) {
    const font = ref.resolve();
    const type0 = font.get("Subtype").isName() && font.get("Subtype").asName() === "Type0";
    const tu = font.get("ToUnicode");
    const cmap = tu.isStream() ? parseToUnicode(new TextDecoder("latin1").decode(tu.readStream().asUint8Array())) : null;
    const enc = font.get("Encoding");
    const encName = enc.isName() ? enc.asName() : enc.isDictionary() && enc.get("BaseEncoding").isName() && !enc.get("Differences").isArray() ? enc.get("BaseEncoding").asName() : "";
    if (cmap) {
      this.bytes = type0 ? Math.max(2, cmap.bytes) : 1;
      this.toCode = (ch) => cmap.map.get(ch) ?? -1;
    } else if (!type0 && encName === "WinAnsiEncoding") {
      this.bytes = 1;
      this.toCode = winAnsi;
    } else if (!type0) {
      // Unknown or Standard encoding: only plain ASCII letters and digits are safe.
      this.bytes = 1;
      this.toCode = (ch) => (/^[A-Za-z0-9 .,:;!?()/-]$/.test(ch) ? ch.charCodeAt(0) : -1);
    } else throw new Error("Type0 font without ToUnicode");

    if (type0) {
      const desc = font.get("DescendantFonts", 0);
      this.defaultWidth = desc.get("DW").isNumber() ? desc.get("DW").asNumber() : 1000;
      const w = desc.get("W");
      for (let i = 0; w.isArray() && i < w.length; ) {
        const first = w.get(i).asNumber();
        const next = w.get(i + 1);
        if (next.isArray()) {
          for (let j = 0; j < next.length; j++) this.widths.set(first + j, next.get(j).asNumber());
          i += 2;
        } else {
          const last = next.asNumber();
          const width = w.get(i + 2).asNumber();
          for (let c = first; c <= last && c - first < 0xffff; c++) this.widths.set(c, width);
          i += 3;
        }
      }
    } else {
      const first = font.get("FirstChar").isNumber() ? font.get("FirstChar").asNumber() : 0;
      const ws = font.get("Widths");
      for (let i = 0; ws.isArray() && i < ws.length; i++) this.widths.set(first + i, ws.get(i).asNumber());
      const missing = font.get("FontDescriptor", "MissingWidth");
      this.defaultWidth = missing.isNumber() ? missing.asNumber() : 0;
    }
  }

  /** Finds a font by name in a resource dictionary, including those of nested form XObjects. */
  static find(resources: mupdf.PDFObject, fontName: string, seen: Set<string>, depth = 0): PdfFontEncoder | null {
    const want = fontName.replace(/-Identity-[HV]$/, "");
    let hit: mupdf.PDFObject | null = null;
    const fonts = resources.get("Font");
    if (fonts.isDictionary()) fonts.forEach((v) => {
      if (!hit && names(v.resolve()).includes(want)) hit = v;
    });
    if (hit) {
      try {
        return new PdfFontEncoder(hit, seen);
      } catch {
        return null;
      }
    }
    const xobjs = resources.get("XObject");
    let found: PdfFontEncoder | null = null;
    if (depth < 3 && xobjs.isDictionary()) xobjs.forEach((x) => {
      const res = x.resolve().get("Resources");
      if (!found && res.isDictionary()) found = PdfFontEncoder.find(res, fontName, seen, depth + 1);
    });
    return found;
  }

  private code(ch: string): number {
    const c = this.toCode(ch);
    if (c < 0) return -1;
    // Without a ToUnicode map we only trust characters this font has already drawn on the page.
    if (this.widths.size && !this.widths.get(c) && ch !== " " && !this.seen.has(ch)) return -1;
    return c;
  }

  /** True when every non-space character can be drawn with this (possibly subset) font. */
  canEncode(text: string): boolean {
    return [...text.replace(/\s/g, "")].every((ch) => this.code(ch) >= 0);
  }

  /** Advance width of a character in em. */
  width(ch: string): number {
    if (ch === " " && this.code(" ") < 0) return 0.28;
    return (this.widths.get(this.code(ch)) ?? this.defaultWidth) / 1000;
  }

  /** A TJ operator for one line; spaces the font lacks become kerning gaps. */
  show(text: string): string {
    const hasSpace = this.code(" ") >= 0;
    const words = hasSpace ? [text] : text.split(" ");
    const hex = (w: string) => `<${[...w].map((ch) => this.code(ch).toString(16).padStart(this.bytes * 2, "0")).join("")}>`;
    return `[${words.map(hex).join(` ${(-this.width(" ") * 1000).toFixed(1)} `)}] TJ`;
  }
}

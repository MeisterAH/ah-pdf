// Shared types between the UI and the MuPDF worker.
// All geometry is in MuPDF page space: PDF points, origin top-left, page rotation applied.

export type Point = [number, number];
export type Rect = [number, number, number, number];
export type Quad = [number, number, number, number, number, number, number, number];
export type RGB = [number, number, number];

export type FontFamily = "serif" | "sans" | "mono";

export type AnnotSpec =
  | { type: "Highlight" | "Underline" | "StrikeOut"; from: Point; to: Point; color: RGB }
  | { type: "Ink"; paths: Point[][]; color: RGB; width: number }
  | { type: "Square" | "Circle"; rect: Rect; color: RGB; width: number }
  | { type: "Line"; a: Point; b: Point; color: RGB; width: number; arrow: boolean }
  | { type: "Text"; point: Point; contents: string; color: RGB }
  | { type: "FreeText"; rect: Rect; contents: string; fontSize: number; color: RGB };

export type EditOp =
  | { kind: "rotatePages"; pages: number[]; delta: number }
  | { kind: "deletePages"; pages: number[] }
  | { kind: "reorderPages"; order: number[] }
  | { kind: "insertPdf"; at: number; bytes: Uint8Array; name: string }
  | { kind: "insertBlank"; at: number }
  | { kind: "addAnnot"; page: number; annot: AnnotSpec }
  | { kind: "deleteAnnot"; page: number; index: number }
  | { kind: "moveAnnot"; page: number; index: number; rect: Rect }
  | { kind: "setAnnotContents"; page: number; index: number; contents: string }
  | { kind: "addImage"; page: number; rect: Rect; image: Uint8Array }
  // family "original" reuses the font found in `rect`, then `fontFile` (closest installed font), then a Base14 font.
  // `insert` skips the redaction and places new text at the top-left of `rect`.
  | {
      kind: "replaceText"; page: number; rect: Rect; text: string; fontSize: number; family: FontFamily | "original";
      bold: boolean; italic: boolean; color: RGB; insert?: boolean; fontFile?: Uint8Array;
    }
  | { kind: "setField"; page: number; index: number; value: string | boolean };

export interface TextLine {
  bbox: Rect;
  text: string;
  size: number;
}

export interface TextBlock {
  bbox: Rect;
  text: string;
  lines: TextLine[];
  fontSize: number;
  /** Closest Base14 family, used when the original font can't be reused. */
  family: FontFamily;
  /** Original PDF font name without subset prefix, e.g. "Calibri-Bold". */
  fontName: string;
  bold: boolean;
  italic: boolean;
  color: RGB;
}

export interface AnnotInfo {
  page: number;
  index: number;
  type: string;
  rect: Rect;
  contents: string;
  color: RGB | null;
  author: string;
  modified: number;
}

export interface FieldInfo {
  index: number;
  rect: Rect;
  type: "text" | "checkbox" | "radiobutton" | "combobox" | "listbox" | "button" | "signature" | string;
  name: string;
  value: string;
  options: string[];
  multiline: boolean;
  readOnly: boolean;
}

export interface OutlineNode {
  title: string;
  page: number | null;
  children: OutlineNode[];
}

export interface DocState {
  bytes: Uint8Array;
  pageCount: number;
  canUndo: boolean;
  canRedo: boolean;
}

// Copies pdf.js runtime assets (CMaps, standard fonts, wasm decoders) into public/ so they ship with the app.
import { cpSync, mkdirSync } from "node:fs";
const src = "node_modules/pdfjs-dist";
mkdirSync("public/pdfjs", { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(`${src}/${dir}`, `public/pdfjs/${dir}`, { recursive: true });

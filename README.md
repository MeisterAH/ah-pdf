# AH PDF

**A clean, modern PDF viewer and editor for Linux / GNOME. made with claude code**

View, annotate, sign, edit text, fill forms, rearrange pages and convert Office documents, all in one app that
fits into the GNOME desktop. Packaged as `.deb` and AppImage.

<!-- TODO: add a screenshot here -->

**Tech stack:** Electron · React · TypeScript · Vite · pdf.js (rendering) · MuPDF/WebAssembly (editing engine) · Vitest

## Features
- **View:** tabs, thumbnails, table of contents, search, zoom (fit page/width), two-page view, rotate view, presentation mode (F5), print
- **Annotate:** highlight, underline, strikethrough, freehand, rectangle, ellipse, arrow, line, note, text box, image, signature (draw, type, upload)
- **Create:** new blank PDFs (A4/A5/A3/Letter, portrait/landscape) or one PDF combined from PDFs, images and Office files (Ctrl+N)
- **Edit:** change existing paragraphs or click empty space to add text. The original embedded font, size, colour and line spacing are reused; if the embedded subset lacks a glyph, the closest installed font (via fontconfig) or a standard PDF font is used instead. Fill in forms.
- **Pages:** rotate, delete, reorder via drag & drop, merge, insert blank pages, extract, split
- **Formats:** PDF natively; XPS/EPUB/CBZ/images via MuPDF; DOCX/DOC/ODT/RTF/XLSX/ODS/CSV/PPTX/ODP via LibreOffice (view only, saveable as PDF)
- **Look:** Liquid Glass or Adwaita; colour schemes Auto/Light/Dark/OLED black (main menu → Stil / Farbschema)

## Development
```sh
npm install
npm run dev        # Vite + Electron with hot reload
npm test           # engine tests (MuPDF)
npm run dist       # release/*.deb and *.AppImage
```

`scripts/restart.sh` starts an invisible test instance with remote debugging on port 9229; `scripts/cdp.mjs` drives it (`eval`, `click`, `drag`, `key`, `type`, `shot`).

## Installation
```sh
sudo apt install ./release/ahpdfviewer_0.1.0_amd64.deb
```
LibreOffice is only needed for Office formats (`sudo apt install libreoffice`). For editing text in Word exports, the metric-compatible Office fonts help: `sudo apt install fonts-crosextra-carlito fonts-crosextra-caladea`.

## License

AGPL-3.0-or-later (because of MuPDF), see [`LICENSE`](LICENSE).

// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

// Ambient declaration so TypeScript accepts importing markdown files as raw
// text. esbuild inlines these as strings at build time via the `text` loader
// (see esbuild.js).
declare module "*.html" {
  const content: string;
  export default content;
}

declare module "*.md" {
  const content: string;
  export default content;
}

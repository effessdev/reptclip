// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "node:fs";
import Module from "node:module";

/** Lets tests that run under tsx import `.md` and `.html` files as text, like esbuild's text loader. */
for (const ext of [".md", ".html"]) {
  (Module as any)._extensions[ext] = (mod: any, filename: string) => {
    mod.exports = fs.readFileSync(filename, "utf8");
  };
}

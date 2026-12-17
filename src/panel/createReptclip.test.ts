// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as path from "path";
import { buildReptclipTemplate } from "../core/context/reptclipTemplate";

test("the REPTCLIP template uses the project root directory name", () => {
  const rootDir = path.join("C:", "Users", "example", "reptclip");
  assert.equal(
    buildReptclipTemplate(rootDir),
    "# reptclip\n\nWrite your instructions here.\n",
  );
});

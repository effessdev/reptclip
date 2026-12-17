// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";

export function buildReptclipTemplate(rootDir: string): string {
  return `# ${path.basename(rootDir)}

Write your instructions here.
`;
}

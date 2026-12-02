// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * How many outline fingerprints are worth remembering. One entry per outlined
 * file, small, but a session that outlines a whole tree should not keep every
 * path for the life of the extension host. 200 covers a long conversation;
 * past that the entry stored longest ago is dropped, and the next `outline` of
 * that file simply records a fresh one.
 */
export const MAX_OUTLINE_HASHES = 200;

/**
 * Drops the oldest entries until the map fits the limit. Age is insertion
 * order, and `rememberOutlineHash` is the only writer, so the first key is the
 * fingerprint stored longest ago.
 */
export function pruneOutlineHashes(
  hashes: Map<string, string>,
  limit: number = MAX_OUTLINE_HASHES,
): void {
  while (hashes.size > limit) {
    const oldest = hashes.keys().next().value;
    if (oldest === undefined) {
      return;
    }
    hashes.delete(oldest);
  }
}

/**
 * Records a fingerprint and keeps the map bounded. `Map.set` on an existing
 * key leaves the key where it was, so a file that is outlined again would age
 * as if it had never been seen and could be dropped while newer entries
 * survive; deleting first moves it to the young end. The prune then keeps the
 * budget in the same write, so no caller can grow the map without it.
 */
export function rememberOutlineHash(
  hashes: Map<string, string>,
  absPath: string,
  hash: string,
  limit: number = MAX_OUTLINE_HASHES,
): void {
  hashes.delete(absPath);
  hashes.set(absPath, hash);
  pruneOutlineHashes(hashes, limit);
}

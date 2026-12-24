# Safe reads and searches

## Embedding guard

Every embedded file read passes through a single shared embedding guard with no bypasses. No individual feature or hand-written path list can skip it.

- **Path boundaries:** Absolute paths and paths resolving outside the project root are rejected.
- **Symlink resolution:** Symlinks inside the project are validated against their resolved target, not their lexical name. Targets outside the project, ignored files, or paths inside `.git` are rejected.

## Read and write block routing

`block-type: read` blocks use the same guarded pipeline as context generation—including `.gitignore` enforcement, size and binary guards, and the Markdown builder—so there is no separate implementation to bypass. `block-type: write` blocks are routed to the Search/Replace pipeline instead.

## File filtering and concurrency

Oversized, binary, and non-UTF-8 files are skipped automatically and replaced with a descriptive placeholder in the output. They still appear in the project info listing, but without a line count.

| Guard                | Behavior                                                         |
| -------------------- | ---------------------------------------------------------------- |
| **File size**        | Files over 1 MB are skipped.                                     |
| **Binary detection** | Detected via NUL-byte sniffing and skipped.                      |
| **Encoding**         | Non-UTF-8 legacy encodings are rejected instead of pasted as ``. |
| **Concurrency**      | Up to 32 files are read or line-counted concurrently.            |

## Code fence escaping

Embedded file content cannot break out of its own Markdown code fence. Each file's fence is generated one backtick longer than the longest backtick run inside that file, preventing its content from prematurely closing the embedded section.

## Search sandboxing and timeouts

Search patterns are validated and isolated to prevent freezing the editor:

- **ReDoS protection:** Patterns shaped for catastrophic backtracking (such as `(a+)+`) are refused before execution.
- **Isolated execution:** Every search batch runs in an isolated, time-boxed sandbox so unexpected runaway patterns are forcibly stopped.
- **Match validation:** Every match is re-checked through the embedding guard, re-validated as UTF-8, and dropped if its matched line contains a NUL byte.

### Batched timeouts

Instead of one uninterruptible call against the 15-second limit (`reptclip.searchTimeout`), searches are split into batches by combined file size (`reptclip.searchBatchSize`). Only the current batch counts against the remaining time budget.

If the deadline is reached, you are prompted to continue or stop:

- **Continue:** Doubles the remaining time and resumes from the current batch while keeping all earlier results.
- **Decline:** Ends the search with the standard timeout error.

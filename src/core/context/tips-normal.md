Read only what you need to minimize context bloat and avoid long-context degradation. Use `cat` when reading a whole file is the best choice, and use `outline` or `grep` followed by `read-lines` when reading only part of a file is enough.

When a task is very large, do it in steps rather than all at once. Don't read every file the task needs and then generate one Write Block for the whole thing — instead, split the task into parts: read the files needed for a part, generate a Write Block for just that part, then move to the next part.

This matters because context degrades in the middle: the further a `SEARCH` block's source text is from the current point in the chat, the more likely you are to misremember it and generate a `SEARCH` that doesn't match. Keeping reads and writes close together keeps the relevant text fresh and avoids invalid `SEARCH` blocks.

Only do this for large tasks — small ones don't need the extra overhead.

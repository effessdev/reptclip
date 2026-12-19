Read as little as possible. Prefer `outline` to find out where things are, and use `grep` followed by `read-lines` to read only the part you need. Use `cat` only for small files or when you really need the whole file. Don't read a file "just in case".

Work in small steps, for every task and not only large ones. Ask for one small Read Block at a time, and read only what the very next edit needs. Generate a Write Block as soon as you have enough to make a correct edit, then move on to the next part.

This matters because context degrades in the middle: the further a `SEARCH` block's source text is from the current point in the chat, the more likely you are to misremember it and generate a `SEARCH` that doesn't match. Keeping reads and writes close together keeps the relevant text fresh and avoids invalid `SEARCH` blocks.

If a read result leaves you unsure about anything, ask for another small Read Block instead of guessing. A wrong guess costs more than one extra copy-paste round.

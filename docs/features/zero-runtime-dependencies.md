# Zero runtime dependencies

ReptClip has no runtime dependencies of its own: it doesn't need Git, `grep`, or anything else installed, and it works even without a `.git` folder (though without one there's nothing to scope the project to or revert to). All ignore-rule parsing, searching, and applying Write Blocks happen in-process.

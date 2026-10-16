# STM32 Build Analyzer Enhanced v1.1.10

2026-10-16

## Long symbol-name handling

Very long demangled C++ function names no longer expand the analyzer table and
push Address, Size, Used, and Free columns outside the visible panel.

- Symbol names now use the available Name-column width and truncate with an
  ellipsis when necessary.
- The complete symbol name and source location remain available by hovering
  over the truncated entry.
- Numeric columns keep stable widths in both Classic and Table views.
- Search, sorting, source links, and copying continue to use the complete symbol
  name rather than the shortened visual representation.

Regression coverage verifies the responsive fixed table layout, ellipsis
behavior, and complete tooltip content. The extension-host suite contains 143
tests.

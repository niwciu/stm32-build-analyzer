# STM32 Build Analyzer Enhanced v1.1.10

2026-12-24

## 🐛 Bug Fixes

Fixed the long symbol-name issue reported in [#16](https://github.com/niwciu/stm32-build-analyzer/issues/16).

Very long demangled C++ function names no longer expand the analyzer table and
push Address, Size, Used, and Free columns outside the visible panel.

- Symbol names now use the available Name-column width and truncate with an
  ellipsis when necessary.
- The complete symbol name and source location remain available by hovering
  over the truncated entry.

## ⚙️ Improvements

- The table starts with the natural 1.1.9 arrangement and may grow with the Name
  column until the complete table reaches 90% of the available view.
- Every column can be resized in both Classic and Table views. Widths are saved
  per build configuration and view, and **Restore Default Layout** removes the
  customization for the current view.
- Search, sorting, source links, and copying continue to use the complete symbol
  name rather than the shortened visual representation.

Regression coverage verifies the responsive table limit, ellipsis behavior,
and complete tooltip content. The extension-host suite contains 145 tests.

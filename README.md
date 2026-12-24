# STM32 Build Analyzer (Enhanced) 🚀  
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-Extension-blue?logo=visualstudiocode)](#)

> Visual memory analyzer for STM32 projects – works with `.map` and `.elf` files, no matter what toolchain or build system you use.

![Main UI View](images/2.JPG)

---

## ❓ Why This Fork?

The original version was depandet with cmake-tool extension.  
This fork removes that dependency, adds broader file handling, and enhances the UI for developers using VSCode, CMake, Makefiles, or any other custom setups.

---

## 🚀 Key Improvements in This Fork

✅ **Removed CMake dependency** – Works with any build system (Makefile, CubeIDE, etc.)  
✅ **Custom build folder support** – Easily set via UI button or command  
✅ **Improved file discovery** – More robust handling of `.map` and `.elf` files, multi build folders handling,   
✅ **Optimized UI** – Visual memory usage indicators, serach option and sortable symbol view  

---

## 🔍 Features

- Memory region analysis using `.map` and `.elf` files
- Detailed breakdown of memory sections and symbols
- Clickable links from symbols to source files
- Visual panel with color-coded usage (RAM, Flash)
- Three views: Classic, Table and Files
- File-level memory usage matrix with a separate column for each actual linker memory region
- Sorting by symbol name/address/size within each section
- The Name column grows for long symbols until the table reaches 90% of the view, then truncates with a full hover tooltip
- Resizable columns with separately saved Classic/Table layouts for each build configuration and one-click default restoration
- Search filter for regions/sections/symbols with optional case sensitivity
- ARM toolchain integration (`arm-none-eabi-objdump`, `nm`)
- Compatible with any build system
- Build multiple folders auto detection
- Option to point manualy to map and elf object (even wihout .elf .map extension)

---

## 📦 Installation

### From VS Code Marketplace

📥 [Marketplace link placeholder](https://marketplace.visualstudio.com/items?itemName=niwciu.stm32-build-analyzer-enhanced#)

### Manual Installation

#### Requirements

1. Node.js 24 LTS (24.5 or newer) for the development toolchain. The extension still supports VS Code 1.96 and newer.
2. npm installed (included with Node.js).
3. VSCE is installed as a locked development dependency; a global installation is not needed.

#### Build and Install manual
1. Clone the repository:
   ```bash
   git clone https://github.com/niwciu/stm32-build-analyzer.git
   cd stm32-build-analyzer
   ```
2. Install dependencies:
   ```bash
   npm ci --ignore-scripts
   ```
3. Build the .vsix package using vsce:
   ```bash
   npm run vsix
   ```
4. This will generate a file like: `stm32-build-analyzer-enhanced-1.1.10.vsix`

5. Install the extension in VS Code: 
   ```bash
   code --install-extension stm32-build-analyzer-enhanced-1.1.10.vsix
   ```


---

## 🛠 Usage

- Open the Command Palette (`Ctrl+Shift+P`) and run:
  - `STM32 Build Analyzer` – opens the main view
  - `STM32 Build Analyzer Refresh Paths` – re-detects build output folder
  - `STM32 Build Analyzer Add Manual Build Pair` – add a manual map/elf pair via prompts
- Analyzer view updates automatically when build output files change.
- Click the button next to **Name**, **Address**, or **Size** headers to sort symbols within a section (click again to toggle ascending/descending).

---

### Files View

Choose **Files View** from the view selector. Classic and Table views continue to display regions, sections and symbols. Files View provides a flat table with one row per source file (or linked object/archive member) and one column for each actual memory region in the MAP, including multiple RAM banks, external/custom and unused regions. Sort by any region, search file paths or symbols, and use the disclosure arrow to expand a file into its functions/variables in the same region columns. Hover over numeric cells for the contributing sections. Aliases and overlapping symbols are grouped and counted once; unsymbolized bytes are shown as Other bytes per section, so expanded details reconcile with the file total. Click a source filename when debug information provides its path. Mark files using their checkboxes and choose **Show Selected** to focus on those files. Selected total sums all checked files by region, independently of any search; Total (all files) always shows the complete build. Use the clear-selection button in the File header to reset.

File totals come from disjoint linked input-section ranges validated against ELF output sections, rather than from adding symbol sizes.

- Initialized data consumes both its runtime region and its Flash load image; uninitialized/NOLOAD data has no Flash image.
- A source path is used when matching debug information identifies it unambiguously; otherwise the object/archive member is shown. With LTO, contributions may belong to generated objects instead of original source files.
- Padding, linker-generated ranges and ambiguous or unmatched ranges are counted as **Unattributed**. The totals include them. Region names are used as supplied by the linker rather than guessed from their names or addresses.
- Duplicate filenames are disambiguated by full path. Original Classic/Table column layouts and functionality are unchanged.

## ⚙️ Configuration

The extension auto-detects `.map` + `.elf` files in common build folders. If your build outputs use different names or the ELF has no extension, configure a manual pair so the analyzer can still select the correct files.

### How auto-detection works

1. If either `mapFilePath` or `elfFilePath` is configured, both settings must point to readable files. A valid explicit pair is used directly and skips scanning; an incomplete or inaccessible pair produces a clear configuration error.
2. When neither explicit path is configured, the extension asynchronously scans every root in a multi-root workspace for `.map` and `.elf` files with the same basename and treats each matching pair as a build output. Directory symlinks and common dependency/tooling folders are skipped.
3. Manual pairs whose output files have not been built yet are skipped. Available manual and automatically discovered pairs remain selectable.
4. If multiple available pairs are found, you will be prompted to pick the build output. Configure a manual pair when the MAP and ELF names differ.

### Toolchain path behavior

When `toolchainPath` is set, the extension resolves variables and workspace-relative paths, then uses the `arm-none-eabi-objdump` and `arm-none-eabi-nm` binaries from that directory.
If it is **not** set, tools are resolved from your system `PATH`. If a configured directory is missing an individual binary, the extension reports it and falls back to that tool from `PATH`. Tool execution failures are shown as errors instead of displaying misleading `0 B` usage.
Changes to path settings take effect automatically without reloading the VS Code window.
Unset environment variables and unknown named workspace folders are reported explicitly instead of being replaced with an empty string.
`mapFilePath` and `elfFilePath` must be configured together, and invalid explicit paths are reported instead of being silently replaced by automatic discovery. Structurally invalid manual entries and unresolved variables are also reported, while valid manual pairs with outputs that have not been built yet are skipped until those files become available.

### Settings reference

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `stm32BuildAnalyzerEnhanced.mapFilePath` | string | `""` | Absolute or workspace-relative path to the `.map` file. Supports `${userHome}`, `${workspaceFolder}`, `${workspaceFolder:Name}`, and `${env:VAR}`. |
| `stm32BuildAnalyzerEnhanced.elfFilePath` | string | `""` | Absolute or workspace-relative path to the `.elf` file. Supports `${userHome}`, `${workspaceFolder}`, `${workspaceFolder:Name}`, and `${env:VAR}`. |
| `stm32BuildAnalyzerEnhanced.toolchainPath` | string | `""` | Absolute or workspace-relative path to the ARM GNU Embedded toolchain binaries. Supports `${userHome}`, `${workspaceFolder}`, `${workspaceFolder:Name}`, and `${env:VAR}`. |
| `stm32BuildAnalyzerEnhanced.manualBuildPairs` | array | `[]` | List of manual map/elf pairs for builds with non-matching names or locations. Unbuilt pairs are skipped. Path fields support the same variables as the individual path settings. |
| `stm32BuildAnalyzerEnhanced.debug` | boolean | `false` | Enable verbose logging for debugging purposes. |

### Manual map/elf pairs

Add one or more entries in **Settings → STM32 Build Analyzer (Enhanced) → Manual Build Pairs**:

```json
"stm32BuildAnalyzerEnhanced.manualBuildPairs": [
  {
    "label": "Release build",
    "folder": "build/Release",
    "map": "firmware.map",
    "elf": "firmware.out"
  }
]
```

Paths can be absolute or relative. `map` and `elf` paths may be relative to the `folder` when provided.
Manual pairs are treated as alternative build outputs: a pair is offered only when both configured files are readable. This allows projects with many configurations to analyze whichever outputs are currently built without requiring every configured pair to exist.

You can also add a manual pair from the Command Palette using **STM32 Build Analyzer Add Manual Build Pair**, which writes a new entry into the settings for you.

---

## 📜 Changelog

See [CHANGELOG.md](CHANGELOG.md) for full version history.

---

## 🤝 Contributing
 
Contributions are welcome! Please fork the repo and submit a pull request:

1. Fork the repository
2. Create your feature branch (`git checkout -b feature-name`)
3. Commit your changes (`git commit -m "Add feature"`)
4. Push to branch (`git push origin feature-name`)
5. Open a Pull Request

If you find bugs or want to request features, feel free to [open an issue](https://github.com/niwciu/stm32-build-analyzer/issues).


---

## ⚖️ License & Attribution

This extension is licensed under the [MIT License](LICENSE).  
Originally created by Aleksei Perevozchikov ([ATwice291](https://github.com/ATwice291))  
Fork maintained by [niwciu](https://github.com/niwciu) with enhancements described above.

---

<!-- SEO note -->
STM32 build analyzer for memory usage, symbol tracking, and map/elf inspection – compatible with Makefiles, CubeIDE, and other toolchains.

## ❤️ Thank you for using this version of STM32 Build Analyzer!

</br></br>
<div align="center">

***

![myEmbeddedWayBanerWhiteSmaller](https://github.com/user-attachments/assets/f4825882-e285-4e02-a75c-68fc86ff5716)
***
</div>

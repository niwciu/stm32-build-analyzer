import * as fs from 'fs';
import type {
  BinutilsRegionParser,
} from '../gnu/GnuBinutilsAdapter';
import type { GnuRegion } from '../gnu/GnuBinutilsParser';

const LLD_MAP_HEADER = /^\s*VMA\s+LMA\s+Size\s+Align\s+Out\s+In\s+Symbol\s*$/mi;
const ST_MEMORY_TITLE = /^\s*STMicroelectronics Memory Configuration\s*$/i;
const ST_MEMORY_HEADER = /^\s*Name\s+Origin\s+Length\s+Bytes-Used\s+%age-Used\s+Attributes\s*$/i;
const ST_MEMORY_ROW = /^\s*([A-Za-z_.$][\w.$-]*|\*default\*)\s+(0x[0-9a-f]+|\d+)\s+(0x[0-9a-f]+|\d+)\s+(0x[0-9a-f]+|\d+)\s+(\d+(?:\.\d+)?)%\s*(?:[A-Za-z!]+)?\s*$/i;
const MEMORY_REGION = /^\s*([A-Za-z_.$][\w.$-]*)\s*(?:\([^)]*\))?\s*:\s*(?:ORIGIN|org)\s*=\s*([^,\r\n]+),\s*(?:LENGTH|len)\s*=\s*([^;\r\n]+?)\s*;?\s*$/gmi;

const stReportedUsage = new WeakMap<GnuRegion, number>();

/** ST linker-reported bytes, kept separate from ELF-derived section occupancy. */
export function getStMapReportedUsed(region: GnuRegion): number | undefined {
  return stReportedUsage.get(region);
}

/** Parses LLD memory regions from the ST MAP table, or from literal linker-script MEMORY declarations. */
export class LlvmLldMapParser implements BinutilsRegionParser {
  parseFile(mapFile: string, linkerScriptPaths: readonly string[] = []): GnuRegion[] {
    const map = readText(mapFile, 'LLD MAP');
    if (!LLD_MAP_HEADER.test(map)) {
      throw new Error(
        `Embedded Build Analyzer: MAP file "${mapFile}" does not contain the `
        + 'supported native LLD VMA/LMA/Size/Align/Out/In/Symbol header.'
      );
    }
    const stRegions = parseStMemoryTable(map, mapFile);
    if (stRegions) {
      verifyStRegionsAgainstScripts(stRegions, linkerScriptPaths);
      return stRegions;
    }

    if (linkerScriptPaths.length === 0) {
      throw new Error(
        'Embedded Build Analyzer: native LLD analysis requires a linker script '
        + 'with literal MEMORY declarations so region capacities are known.'
      );
    }

    const regions: GnuRegion[] = [];
    const names = new Set<string>();
    for (const scriptPath of linkerScriptPaths) {
      const script = stripComments(readText(scriptPath, 'linker script'));
      for (const block of memoryBlocks(script, scriptPath)) {
        MEMORY_REGION.lastIndex = 0;
        for (let match = MEMORY_REGION.exec(block); match;
          match = MEMORY_REGION.exec(block)) {
          const name = match[1];
          if (names.has(name)) {
            throw new Error(
              `Embedded Build Analyzer: duplicate MEMORY region "${name}" `
              + `while reading "${scriptPath}".`
            );
          }
          const startAddress = parseLiteral(match[2].trim(), 'origin', name);
          const size = parseLiteral(match[3].trim(), 'length', name);
          if (!Number.isSafeInteger(startAddress + size)) {
            throw new Error(
              `Embedded Build Analyzer: MEMORY region "${name}" exceeds `
              + 'JavaScript safe integer precision.'
            );
          }
          names.add(name);
          regions.push({ name, startAddress, size, used: 0, sections: [] });
        }
      }
    }

    if (regions.length === 0) {
      throw new Error(
        'Embedded Build Analyzer: no supported literal MEMORY declarations were '
        + 'found. Computed expressions and generated linker scripts require a '
        + 'materialized script with numeric ORIGIN and LENGTH values.'
      );
    }
    return regions;
  }
}

function parseStMemoryTable(map: string, mapFile: string): GnuRegion[] | undefined {
  const lines = map.split(/\r?\n/);
  const titleIndexes = lines.flatMap((line, index) => ST_MEMORY_TITLE.test(line) ? [index] : []);
  if (titleIndexes.length === 0) {
    return undefined;
  }
  const tableError = (reason: string): Error => new Error(
    `Embedded Build Analyzer: ST memory table in MAP file "${mapFile}" ${reason}.`
  );
  if (titleIndexes.length !== 1) {
    throw tableError('contains duplicate STMicroelectronics Memory Configuration markers');
  }

  const titleIndex = titleIndexes[0];
  const lldHeaderIndex = lines.findIndex(line => LLD_MAP_HEADER.test(line));
  if (lldHeaderIndex <= titleIndex) {
    throw tableError('must precede the native LLD section header');
  }
  const tableLines = lines.slice(titleIndex + 1, lldHeaderIndex)
    .filter(line => line.trim().length > 0);
  if (tableLines.length === 0 || !ST_MEMORY_HEADER.test(tableLines[0])) {
    throw tableError('has missing or unsupported memory table columns');
  }

  const names = new Set<string>();
  const regions: GnuRegion[] = [];
  for (const line of tableLines.slice(1)) {
    const match = ST_MEMORY_ROW.exec(line);
    if (!match) {
      throw tableError(`contains a malformed region row "${line.trim()}"`);
    }
    const [, name, originLiteral, lengthLiteral, usedLiteral, percentage] = match;
    if (names.has(name)) {
      throw tableError(`contains duplicate region "${name}"`);
    }
    names.add(name);
    // Like GNU MAP catch-all regions, *default* is not an explicitly bounded
    // memory capacity and cannot participate in section attribution.
    if (name.toLowerCase() === '*default*') {
      continue;
    }
    const origin = parseLiteral(originLiteral, 'origin', name);
    const size = parseLiteral(lengthLiteral, 'length', name);
    const reportedUsed = parseLiteral(usedLiteral, 'reported bytes-used', name);
    if (!Number.isSafeInteger(origin + size)) {
      throw tableError(`contains region "${name}" whose range exceeds JavaScript safe integer precision`);
    }
    if (reportedUsed > size || Number(percentage) > 100) {
      throw tableError(`contains region "${name}" whose reported usage exceeds capacity`);
    }
    const region: GnuRegion = { name, startAddress: origin, size, used: 0, sections: [] };
    stReportedUsage.set(region, reportedUsed);
    regions.push(region);
  }
  const positiveRegions = regions.filter(region => region.size > 0)
    .sort((left, right) => left.startAddress - right.startAddress);
  if (positiveRegions.length === 0) {
    throw tableError('contains no usable memory regions');
  }
  for (let index = 1; index < positiveRegions.length; index++) {
    const previous = positiveRegions[index - 1];
    const current = positiveRegions[index];
    if (current.startAddress < previous.startAddress + previous.size) {
      throw tableError(`contains overlapping regions "${previous.name}" and "${current.name}"`);
    }
  }
  return regions;
}

function verifyStRegionsAgainstScripts(
  regions: readonly GnuRegion[],
  linkerScriptPaths: readonly string[]
): void {
  // The concrete ST table takes precedence over computed declarations from a
  // source linker script. Check literal declarations of matching region names
  // where available; do not require a separate materialized script.
  const byName = new Map(regions.map(region => [region.name, region]));
  for (const scriptPath of linkerScriptPaths) {
    const script = stripComments(readText(scriptPath, 'linker script'));
    for (const block of memoryBlocks(script, scriptPath)) {
      MEMORY_REGION.lastIndex = 0;
      for (let match = MEMORY_REGION.exec(block); match; match = MEMORY_REGION.exec(block)) {
        const region = byName.get(match[1]);
        if (!region) {
          continue;
        }
        const origin = parseOptionalLiteral(match[2].trim(), 'origin', region.name);
        const size = parseOptionalLiteral(match[3].trim(), 'length', region.name);
        if ((origin !== undefined && origin !== region.startAddress)
          || (size !== undefined && size !== region.size)) {
          throw new Error(
            `Embedded Build Analyzer: ST MAP memory region "${region.name}" conflicts with `
            + `literal MEMORY declarations in linker script "${scriptPath}". `
            + 'Verify that the MAP, ELF, and linker script belong to the same build.'
          );
        }
      }
    }
  }
}

function parseOptionalLiteral(value: string, field: string, region: string): number | undefined {
  return /^(0x[0-9a-f]+|\d+)([KMG])?$/i.test(value)
    ? parseLiteral(value, field, region)
    : undefined;
}

function memoryBlocks(content: string, scriptPath: string): string[] {
  const blocks: string[] = [];
  const marker = /\bMEMORY\b/g;
  for (let match = marker.exec(content); match; match = marker.exec(content)) {
    const open = content.indexOf('{', marker.lastIndex);
    if (open < 0) {
      throw new Error(
        `Embedded Build Analyzer: unterminated MEMORY declaration in "${scriptPath}".`
      );
    }
    let depth = 1;
    let cursor = open + 1;
    for (; cursor < content.length && depth > 0; cursor++) {
      if (content[cursor] === '{') {
        depth++;
      } else if (content[cursor] === '}') {
        depth--;
      }
    }
    if (depth !== 0) {
      throw new Error(
        `Embedded Build Analyzer: unterminated MEMORY block in "${scriptPath}".`
      );
    }
    blocks.push(content.slice(open + 1, cursor - 1));
    marker.lastIndex = cursor;
  }
  return blocks;
}

function parseLiteral(value: string, field: string, region: string): number {
  const match = /^(0x[0-9a-f]+|\d+)([KMG])?$/i.exec(value);
  if (!match) {
    throw new Error(
      `Embedded Build Analyzer: MEMORY region "${region}" has unsupported ${field} `
      + `expression "${value}"; use a materialized numeric literal.`
    );
  }
  const base = match[1].toLowerCase().startsWith('0x') ? 16 : 10;
  const multiplier = match[2]
    ? 1024 ** ('KMG'.indexOf(match[2].toUpperCase()) + 1)
    : 1;
  const result = Number.parseInt(match[1], base) * multiplier;
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error(
      `Embedded Build Analyzer: MEMORY region "${region}" has invalid ${field} `
      + `literal "${value}".`
    );
  }
  return result;
}

function stripComments(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function readText(filePath: string, label: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Embedded Build Analyzer: cannot read ${label} "${filePath}": ${message}`
    );
  }
}

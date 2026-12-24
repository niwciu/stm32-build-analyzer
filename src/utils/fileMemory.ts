import { Region, Section, SymbolEntry, FileContribution } from '../models';

interface InputRange {
    object: string;
    start: number;
    size: number;
}

interface OutputRange {
    name: string;
    start: number;
    size: number;
    load: number;
    inputs: InputRange[];
}

export type MemoryKind = 'flash' | 'ram' | 'other';
export interface MemoryAmounts { flash: number; ram: number; other: number }
export interface FilePart extends FileContribution {
    region: string;
    section: string;
    kind: MemoryKind;
}
export interface FileGroup extends MemoryAmounts {
    key: string;
    name: string;
    parts: FilePart[];
    source?: string;
}

// GNU ld lists output sections without indentation, and input sections
// indented beneath them. Both names can wrap to a separate line.
export function parseMapContributions(content: string): OutputRange[] {
    const outputs: OutputRange[] = [];
    let active = false;
    let current: OutputRange | undefined;
    let pending: { name: string; output: boolean } | undefined;
    const addresses = /^(0x[\da-f]+)\s+(0x[\da-f]+)(?:\s+(.*))?$/i;
    const names = /^([A-Za-z_.$][^\s=()]*)\s*(.*)$/;
    for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        if (line === 'Linker script and memory map') { active = true; continue; }
        if (!active) { continue; }
        if (/^(Cross Reference Table|Archive member included|Discarded input sections)/.test(line)) { break; }
        if (!line) { pending = undefined; continue; }
        const indented = /^\s/.test(raw);
        let name: string;
        let output: boolean;
        let values: string;
        const named = names.exec(line);
        if (named) {
            name = named[1];
            output = !indented;
            values = named[2];
            if (output) { current = undefined; }
            if (!values) { pending = { name, output }; continue; }
        } else if (pending && addresses.test(line)) {
            ({ name, output } = pending);
            values = line;
        } else {
            pending = undefined;
            continue;
        }
        pending = undefined;
        const match = addresses.exec(values);
        if (!match) { continue; }
        const start = Number(match[1]);
        const size = Number(match[2]);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) ||
            !Number.isSafeInteger(start + size) || size <= 0) { continue; }
        const rest = match[3] ?? '';
        if (output) {
            const load = /\bload address\s+(0x[\da-f]+)/i.exec(rest);
            current = { name, start, size, load: load ? Number(load[1]) : start, inputs: [] };
            outputs.push(current);
        } else if (current && /(?:\.(?:o|obj)|\.a\([^()]+\))$/i.test(rest)) {
            if (start >= current.start && start + size <= current.start + current.size) {
                current.inputs.push({ object: rest.replace(/\\/g, '/'), start, size });
            }
        }
    }
    return outputs;
}

function sourceCandidate(object: string, symbol: SymbolEntry): string | undefined {
    if (!symbol.path) { return undefined; }
    const filename = object.replace(/^.*\(/, '').replace(/\)$/, '').split('/').pop() ?? '';
    const objectStem = filename.replace(/\.(o|obj)$/i, '');
    const sourceName = symbol.path.replace(/\\/g, '/').split('/').pop() ?? '';
    const sourceStem = sourceName.replace(/\.[^.]+$/, '');
    return objectStem === sourceName || objectStem === sourceStem ? symbol.path : undefined;
}

// Partition an ELF section into disjoint byte ranges. Overlap between different
// objects and all uncovered bytes are unattributed, never added twice.
function partition(output: OutputRange): Array<{ object: string | null; start: number; size: number }> {
    const events = new Map<number, Array<{ object: string; delta: number }>>();
    const add = (at: number, object: string, delta: number) => {
        const list = events.get(at) ?? [];
        list.push({ object, delta });
        events.set(at, list);
    };
    events.set(output.start, []);
    events.set(output.start + output.size, []);
    for (const input of output.inputs) {
        add(input.start, input.object, 1);
        add(input.start + input.size, input.object, -1);
    }
    const points = [...events.keys()].sort((a, b) => a - b);
    const active = new Map<string, number>();
    const result: Array<{ object: string | null; start: number; size: number }> = [];
    for (let i = 0; i + 1 < points.length; i++) {
        const start = points[i];
        for (const { object, delta } of events.get(start) ?? []) {
            const count = (active.get(object) ?? 0) + delta;
            if (count === 0) { active.delete(object); } else { active.set(object, count); }
        }
        const object = active.size === 1 ? active.keys().next().value ?? null : null;
        const size = points[i + 1] - start;
        const last = result[result.length - 1];
        if (last && last.object === object && last.start + last.size === start) { last.size += size; }
        else { result.push({ object, start, size }); }
    }
    return result;
}

export function attachFileContributions(regions: Region[], map: string): void {
    const outputs = parseMapContributions(map);
    const sections = regions.flatMap(region => region.sections);
    const sourceCandidates = new Map<string, Set<string>>();
    for (const section of sections) {
        const matches = outputs.filter(o => o.name === section.name && o.size === section.size
            && o.load === section.loadAddress && (o.start === section.startAddress || o.load === section.startAddress));
        if (matches.length !== 1) { continue; }
        const output = matches[0];
        const runtime = sections.find(s => s.name === output.name && s.size === output.size
            && s.startAddress === output.start && s.loadAddress === output.load);
        const symbols = [...(runtime?.symbols ?? [])].sort((a, b) => a.startAddress - b.startAddress);
        let symbolIndex = 0;
        section.fileContributions = partition(output).map(range => {
            while (symbolIndex < symbols.length && symbols[symbolIndex].startAddress < range.start) { symbolIndex++; }
            const contained: SymbolEntry[] = [];
            while (symbolIndex < symbols.length && symbols[symbolIndex].startAddress < range.start + range.size) {
                const symbol = symbols[symbolIndex++];
                if (symbol.startAddress + symbol.size <= range.start + range.size) {
                    contained.push(symbol);
                    if (range.object) {
                        const source = sourceCandidate(range.object, symbol);
                        if (source) {
                            const candidates = sourceCandidates.get(range.object) ?? new Set<string>();
                            candidates.add(source);
                            sourceCandidates.set(range.object, candidates);
                        }
                    }
                }
            }
            return { object: range.object, startAddress: section.startAddress + range.start - output.start,
                runtimeStartAddress: range.start, size: range.size, symbols: contained };
        });
    }
    for (const section of sections) {
        for (const part of section.fileContributions ?? []) {
            const candidates = part.object ? sourceCandidates.get(part.object) : undefined;
            if (candidates?.size === 1) { part.source = [...candidates][0]; }
        }
    }
}

export function classifyMemoryRegion(name: string): MemoryKind {
    if (/ram|dtcm|itcm/i.test(name)) { return 'ram'; }
    if (/flash|rom/i.test(name)) { return 'flash'; }
    return 'other';
}

function unknownPart(section: Section): FileContribution {
    return { object: null, startAddress: section.startAddress, size: section.size, symbols: section.symbols };
}

export function groupByFile(regions: readonly Region[]): FileGroup[] {
    const files = new Map<string, FileGroup>();
    for (const region of regions) {
        const kind = classifyMemoryRegion(region.name);
        for (const section of region.sections) {
            for (const part of section.fileContributions ?? [unknownPart(section)]) {
                const name = part.source ?? part.object ?? 'Unattributed';
                const key = part.source ? 'source:' + part.source : part.object ? 'object:' + part.object : 'unattributed';
                let group = files.get(key);
                if (!group) {
                    group = { key, name, source: part.source, flash: 0, ram: 0, other: 0, parts: [] };
                    files.set(key, group);
                }
                group[kind] += part.size;
                group.parts.push({ ...part, region: region.name, section: section.name, kind });
            }
        }
    }
    return [...files.values()];
}

export interface FileRegionColumn {
    key: string;
    name: string;
    startAddress: number;
    size: number;
    used: number;
}
export interface FileRegionCell {
    bytes: number;
    sections: Record<string, number>;
}
export interface FileRegionDetail {
    key: string;
    name: string;
    section: string;
    description: string;
    source?: string;
    line?: number;
    remainder: boolean;
    bytes: number[];
}
export interface FileRegionRow {
    key: string;
    name: string;
    source?: string;
    objects: string[];
    cells: FileRegionCell[];
    details: FileRegionDetail[];
}
export interface FileRegionMatrix {
    columns: FileRegionColumn[];
    rows: FileRegionRow[];
    totals: number[];
}

interface PartDetail extends Omit<FileRegionDetail, 'bytes'> { size: number }

// Symbols describe intervals inside an already-attributed input contribution.
// Group aliases/overlaps into a single interval, so details reconcile with
// file totals even when symbol metadata is partial or stripped.
function contributionDetails(part: FilePart): PartDetail[] {
    const start = part.runtimeStartAddress ?? part.startAddress;
    const end = start + part.size;
    const symbols = part.symbols.filter(symbol => Number.isSafeInteger(symbol.size)
        && symbol.size > 0 && symbol.startAddress >= start && symbol.startAddress + symbol.size <= end)
        .sort((a, b) => a.startAddress - b.startAddress || b.size - a.size || a.name.localeCompare(b.name));
    const clusters: Array<{ start: number; end: number; symbols: SymbolEntry[] }> = [];
    for (const symbol of symbols) {
        const last = clusters[clusters.length - 1];
        const symbolEnd = symbol.startAddress + symbol.size;
        if (last && symbol.startAddress < last.end) {
            last.end = Math.max(last.end, symbolEnd);
            last.symbols.push(symbol);
        } else {
            clusters.push({ start: symbol.startAddress, end: symbolEnd, symbols: [symbol] });
        }
    }
    const details: PartDetail[] = clusters.map(cluster => {
        const names = [...new Set(cluster.symbols.map(symbol => symbol.name))].sort();
        const identical = cluster.symbols.every(symbol => symbol.startAddress === cluster.start
            && symbol.startAddress + symbol.size === cluster.end);
        const first = cluster.symbols[0];
        const sameSource = Boolean(first.path) && cluster.symbols.every(symbol => symbol.path === first.path && symbol.row === first.row);
        return {
            key: JSON.stringify([part.object, part.section, cluster.start, cluster.end, names]),
            name: names.join(' / '),
            section: part.section,
            size: cluster.end - cluster.start,
            description: (names.length > 1 ? (identical ? 'Aliases (counted once)' : 'Overlapping symbols (combined bytes)') : 'Symbol')
                + ' | ' + part.section + ' | VMA: 0x' + cluster.start.toString(16)
                + (part.object ? ' | ' + part.object : '') + '\n' + names.join('\n'),
            source: sameSource ? first.path : undefined,
            line: sameSource ? first.row : undefined,
            remainder: false,
        };
    });
    const uncovered = part.size - details.reduce((sum, detail) => sum + detail.size, 0);
    if (uncovered > 0) {
        details.push({
            key: 'other:' + part.section,
            name: 'Other bytes (' + part.section + ')',
            section: part.section,
            size: uncovered,
            description: 'Padding, linker-generated bytes or bytes without a known symbol in ' + part.section,
            remainder: true,
        });
    }
    return details;
}

// Do not infer the meaning of region names. Each actual MAP memory region
// remains a separate column, including external/custom and unused regions.
export function buildFileRegionMatrix(regions: readonly Region[]): FileRegionMatrix {
    const columns = regions.map((r, index) => ({
        key: r.name + ':' + r.startAddress + ':' + index,
        name: r.name, startAddress: r.startAddress, size: r.size, used: r.used,
    }));
    const rows = new Map<string, FileRegionRow>();
    const detailMaps = new Map<string, Map<string, FileRegionDetail>>();
    const totals = columns.map(() => 0);
    regions.forEach((region, index) => {
        for (const file of groupByFile([region])) {
            let row = rows.get(file.key);
            if (!row) {
                row = { key: file.key, name: file.name, source: file.source, objects: [], details: [],
                    cells: columns.map(() => ({ bytes: 0, sections: Object.create(null) as Record<string, number> })) };
                rows.set(file.key, row);
                detailMaps.set(file.key, new Map());
            }
            const cell = row.cells[index];
            for (const part of file.parts) {
                cell.bytes += part.size;
                cell.sections[part.section] = (cell.sections[part.section] ?? 0) + part.size;
                if (part.object && !row.objects.includes(part.object)) { row.objects.push(part.object); }
                const map = detailMaps.get(file.key)!;
                for (const detail of contributionDetails(part)) {
                    let entry = map.get(detail.key);
                    if (!entry) {
                        entry = { key: detail.key, name: detail.name, section: detail.section,
                            description: detail.description, source: detail.source, line: detail.line,
                            remainder: detail.remainder, bytes: columns.map(() => 0) };
                        map.set(detail.key, entry);
                        row.details.push(entry);
                    }
                    entry.bytes[index] += detail.size;
                }
            }
            totals[index] += cell.bytes;
        }
    });
    return { columns, rows: [...rows.values()], totals };
}

export function selectedFileTotals(matrix: FileRegionMatrix, selected: ReadonlySet<string>): number[] {
    const totals = matrix.columns.map(() => 0);
    for (const row of matrix.rows) {
        if (!selected.has(row.key)) { continue; }
        row.cells.forEach((cell, index) => { totals[index] += cell.bytes; });
    }
    return totals;
}

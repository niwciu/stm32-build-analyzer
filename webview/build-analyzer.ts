// Build Analyzer Webview Script
// This script runs inside the VS Code webview
import { findByKey } from '../src/utils/keyLookup';
import {
    calculateUsagePercent,
    clampProgressPercent,
} from '../src/utils/usage';
import { createTextMatcher } from '../src/utils/textSearch';
import {
    createAnalysisFailureUiState,
    createSingleViewRenderPlan,
    fitColumnWidthsToMaximum,
    formatSymbolTitle,
    getStoredSortDirective,
} from '../src/utils/viewRendering';

declare function acquireVsCodeApi(): {
    postMessage(message: unknown): void;
    getState(): unknown;
    setState(state: unknown): void;
};

import { Region, Section } from '../src/models';
import { buildFileRegionMatrix, FileRegionMatrix, selectedFileTotals } from '../src/utils/fileMemory';

interface IconUris {
    icon1Uri: string;
    icon2Uri: string;
    icon3Uri: string;
}

type ViewMode = 'classic' | 'table';
type SelectedView = ViewMode | 'files';

interface ViewTableConfig {
    view: ViewMode;
    container: HTMLElement | null;
    table: HTMLTableElement | null;
    body: HTMLTableSectionElement | null;
    head: HTMLElement | null;
}

interface SortState {
    field: string | null;
    isAscending: boolean;
}

type ColumnLayouts = Partial<Record<ViewMode, number[]>>;

const COLUMN_COUNT = 7;
const NAME_COLUMN_INDEX = 2;
const MAXIMUM_TABLE_WIDTH_RATIO = 0.9;
const MINIMUM_COLUMN_WIDTHS = [40, 44, 96, 72, 54, 54, 54];

const vscode = acquireVsCodeApi();

const viewConfigs: Record<ViewMode, ViewTableConfig> = {
    classic: {
        view: 'classic',
        container: document.getElementById('classicView'),
        table: document.getElementById('regionsTable') as HTMLTableElement | null,
        body: document.getElementById('regionsBody') as HTMLTableSectionElement | null,
        head: document.getElementById('regionsHead')
    },
    table: {
        view: 'table',
        container: document.getElementById('tableView'),
        table: document.getElementById('regionsTableModern') as HTMLTableElement | null,
        body: document.getElementById('regionsBodyModern') as HTMLTableSectionElement | null,
        head: document.getElementById('regionsHeadModern')
    }
};

const sortStates: Record<ViewMode, SortState> = {
    classic: { field: null, isAscending: true },
    table: { field: null, isAscending: true }
};

const savedView = vscode.getState() as { view?: unknown; group?: unknown } | undefined;
let currentView: ViewMode = savedView?.view === 'table' ? 'table' : 'classic';
let selectedView: SelectedView = savedView?.view === 'files' || savedView?.group === 'file' ? 'files' : currentView;
let fileSort: { field: string; ascending: boolean } = { field: 'name', ascending: true };
const expandedFiles = new Set<string>();
const selectedFiles = new Set<string>();
let showSelectedFilesOnly = false;
let matrixInput: Region[] | undefined;
let cachedMatrix: FileRegionMatrix | undefined;
let lastRegions: Region[] = [];
const expandedKeys = new Set<string>();
let selectedRowKey: string | null = null;
const selectedKeys = new Set<string>();
let showSelectedOnly = false;
let currentConfigurationKey = '';
let currentColumnLayouts: ColumnLayouts = {};
let columnLayoutFrame: number | undefined;

function sanitizeColumnWidths(value: unknown): number[] | undefined {
    if (
        !Array.isArray(value)
        || value.length !== COLUMN_COUNT
        || value.some(width =>
            typeof width !== 'number'
            || !Number.isFinite(width)
            || width <= 0
        )
    ) {
        return undefined;
    }
    return [...value];
}

function sanitizeColumnLayouts(value: unknown): ColumnLayouts {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return {};
    }

    const stored = value as Record<string, unknown>;
    const layouts: ColumnLayouts = {};
    (['classic', 'table'] as const).forEach(view => {
        const widths = sanitizeColumnWidths(stored[view]);
        if (widths) {
            layouts[view] = widths;
        }
    });
    return layouts;
}

function getMaximumTableWidth(view: ViewMode): number {
    const container = viewConfigs[view].container;
    const availableWidth = container?.clientWidth
        ?? document.getElementById('scroll-container')?.clientWidth
        ?? document.documentElement.clientWidth;
    return Math.max(1, Math.floor(availableWidth * MAXIMUM_TABLE_WIDTH_RATIO));
}

function getTableColumns(table: HTMLTableElement): HTMLTableColElement[] {
    return Array.from(table.querySelectorAll<HTMLTableColElement>('colgroup col'));
}

function clearAppliedColumnWidths(table: HTMLTableElement): void {
    getTableColumns(table).forEach(column => column.style.removeProperty('width'));
    table.style.removeProperty('width');
}

function measureNaturalColumnWidths(table: HTMLTableElement): number[] {
    clearAppliedColumnWidths(table);
    table.classList.add('column-layout-measuring');

    const widths = Array.from({ length: COLUMN_COUNT }, () => 0);
    table.querySelectorAll<HTMLTableRowElement>('tr').forEach(row => {
        if (getComputedStyle(row).display === 'none') {
            return;
        }
        Array.from(row.cells).forEach((cell, index) => {
            if (index < COLUMN_COUNT) {
                widths[index] = Math.max(
                    widths[index],
                    Math.ceil(cell.getBoundingClientRect().width)
                );
            }
        });
    });

    table.classList.remove('column-layout-measuring');
    return widths;
}

function applyColumnWidths(table: HTMLTableElement, widths: readonly number[]): void {
    const columns = getTableColumns(table);
    widths.forEach((width, index) => {
        if (columns[index]) {
            columns[index].style.width = `${width}px`;
        }
    });
    const totalWidth = widths.reduce((total, width) => total + width, 0);
    table.style.width = `${totalWidth}px`;
}

function updateResetColumnWidthsButton(): void {
    const button = document.getElementById('resetColumnWidthsButton');
    button?.classList.toggle('is-hidden', selectedView === 'files' || !currentColumnLayouts[currentView]);
}

function applyCurrentColumnLayout(view: ViewMode): void {
    if (selectedView === 'files' || view !== currentView) {
        return;
    }
    const table = viewConfigs[view].table;
    if (!table) {
        return;
    }

    const storedWidths = currentColumnLayouts[view];
    const naturalOrStoredWidths = storedWidths
        ? [...storedWidths]
        : measureNaturalColumnWidths(table);
    const fittedWidths = fitColumnWidthsToMaximum(
        naturalOrStoredWidths,
        getMaximumTableWidth(view),
        NAME_COLUMN_INDEX
    );
    applyColumnWidths(table, fittedWidths);
    updateResetColumnWidthsButton();
}

function scheduleColumnLayout(view: ViewMode): void {
    if (columnLayoutFrame !== undefined) {
        cancelAnimationFrame(columnLayoutFrame);
    }
    columnLayoutFrame = requestAnimationFrame(() => {
        columnLayoutFrame = undefined;
        applyCurrentColumnLayout(view);
    });
}

function saveColumnLayout(view: ViewMode, widths: number[] | null): void {
    if (!currentConfigurationKey) {
        return;
    }
    vscode.postMessage({
        command: 'saveColumnLayout',
        configurationKey: currentConfigurationKey,
        view,
        widths,
    });
}

function attachColumnResizers(view: ViewMode): void {
    const config = viewConfigs[view];
    const table = config.table;
    const headers = config.head?.querySelectorAll<HTMLElement>('tr:first-child > th, tr:first-child > td');
    if (!table || !headers) {
        return;
    }

    headers.forEach((header, columnIndex) => {
        const resizer = document.createElement('span');
        resizer.className = 'column-resizer';
        resizer.setAttribute('role', 'separator');
        resizer.setAttribute('aria-orientation', 'vertical');
        resizer.setAttribute('aria-label', `Resize column ${columnIndex + 1}`);
        resizer.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
        });
        resizer.addEventListener('pointerdown', event => {
            event.preventDefault();
            event.stopPropagation();

            const columns = getTableColumns(table);
            const startingWidths = columns.map(column =>
                column.getBoundingClientRect().width
            );
            if (startingWidths.length !== COLUMN_COUNT) {
                return;
            }

            const startingX = event.clientX;
            const startingWidth = startingWidths[columnIndex];
            const startingTotal = startingWidths.reduce((total, width) => total + width, 0);
            let changed = false;
            document.body.classList.add('is-column-resizing');

            const onPointerMove = (moveEvent: PointerEvent): void => {
                const maximumColumnWidth = startingWidth
                    + Math.max(0, getMaximumTableWidth(view) - startingTotal);
                const minimumColumnWidth = Math.min(
                    MINIMUM_COLUMN_WIDTHS[columnIndex] ?? 40,
                    maximumColumnWidth
                );
                const nextWidth = Math.max(
                    minimumColumnWidth,
                    Math.min(
                        maximumColumnWidth,
                        startingWidth + moveEvent.clientX - startingX
                    )
                );
                const nextWidths = [...startingWidths];
                nextWidths[columnIndex] = nextWidth;
                applyColumnWidths(table, nextWidths);
                const moved = Math.abs(nextWidth - startingWidth) >= 0.5;
                if (moved || changed) {
                    currentColumnLayouts[view] = nextWidths;
                    changed = true;
                    updateResetColumnWidthsButton();
                }
            };

            const onPointerUp = (): void => {
                document.removeEventListener('pointermove', onPointerMove);
                document.removeEventListener('pointerup', onPointerUp);
                document.removeEventListener('pointercancel', onPointerUp);
                document.body.classList.remove('is-column-resizing');
                if (changed && currentColumnLayouts[view]) {
                    saveColumnLayout(view, currentColumnLayouts[view] ?? null);
                }
            };

            document.addEventListener('pointermove', onPointerMove);
            document.addEventListener('pointerup', onPointerUp);
            document.addEventListener('pointercancel', onPointerUp);
        });
        header.appendChild(resizer);
    });
}

// Get icon URIs from data attributes on body
function getIconUris(): IconUris {
    const body = document.body;
    return {
        icon1Uri: body.dataset.icon1Uri || '',
        icon2Uri: body.dataset.icon2Uri || '',
        icon3Uri: body.dataset.icon3Uri || ''
    };
}

function formatBytes(bytes: number, decimals = 2): string {
    if (bytes <= 0) {
      return '0 B';
    }
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    const value = parseFloat((bytes / Math.pow(k, i)).toFixed(decimals));
    return `${value} ${sizes[i]}`;
}

function resetTableRegions(tableBody: HTMLTableSectionElement | null): void {
    if (tableBody) {
        tableBody.innerHTML = '';
    }
}

function buildRegionKey(region: Region): string {
    return `region:${region.name}`;
}

function buildSectionKey(region: Region, section: Section): string {
    return `section:${region.name}::${section.name}`;
}

function fillTableRegions(regions: Region[], tableBody: HTMLTableSectionElement, icons: IconUris): void {
    tableBody.innerHTML = '';

    let id = 0;

    regions.forEach(region => {
        id++;
        const regionId = id;
        const regionKey = buildRegionKey(region);
        const percent = calculateUsagePercent(region.used, region.size);
        const progressWidth = clampProgressPercent(percent);

        const tableTr = document.createElement('tr');
        tableTr.className = 'toggleTr level-1';
        tableTr.setAttribute('data-level', '1');
        tableTr.setAttribute('data-id', regionId.toString());
        tableTr.setAttribute('data-key', regionKey);

        const tableTd1 = document.createElement('td');
        const plus = document.createElement('span');
        plus.className = 'toggle';
        plus.textContent = '+';
        tableTd1.appendChild(plus);

        const bar = document.createElement('div');
        bar.className = 'bar';
        const progress = document.createElement('div');
        progress.setAttribute('style', `
            width: ${progressWidth}%;
            background-color: ${percent > 95 ? 'var(--vscode-minimap-errorHighlight)' : 
                             percent > 75 ? 'var(--vscode-minimap-warningHighlight)' : 
                             'var(--vscode-minimap-infoHighlight)'}; 
            height: 100%;
            color: ${percent > 50 ? 'white' : 'black'};
            text-align: center;
            font-size: 0.85em;
            line-height: 1.4em;
        `);
        progress.textContent = `${percent.toFixed(2)}%`;
        bar.appendChild(progress);
        tableTd1.appendChild(bar);

        const tableTd2 = document.createElement('td');
        const img = document.createElement('img');
        img.src = icons.icon1Uri;
        img.alt = 'Icon';
        img.style.width = '16px';
        img.style.height = '16px';
        img.style.verticalAlign = 'middle';
        img.style.marginRight = '5px';
        tableTd2.appendChild(img); 
        tableTd2.appendChild(document.createTextNode(` ${region.name} `));

        const tableTd3 = document.createElement('td');
        tableTd3.appendChild(document.createTextNode(`0x${region.startAddress.toString(16).padStart(8,'0')}`));

        const tableTd4 = document.createElement('td');
        tableTd4.className = 'right-align';
        tableTd4.appendChild(document.createTextNode(formatBytes(region.size)));

        const tableTd5 = document.createElement('td');
        tableTd5.className = 'right-align';
        tableTd5.appendChild(document.createTextNode(formatBytes(region.used)));

        const tableTd6 = document.createElement('td');
        tableTd6.className = 'right-align';
        tableTd6.appendChild(document.createTextNode(formatBytes(region.size - region.used)));

        const tableTdSelect = document.createElement('td');
        tableTdSelect.className = 'selection-cell';

        tableTr.appendChild(tableTd1);
        tableTr.appendChild(tableTdSelect);
        tableTr.appendChild(tableTd2);
        tableTr.appendChild(tableTd3);
        tableTr.appendChild(tableTd4);
        tableTr.appendChild(tableTd5);
        tableTr.appendChild(tableTd6);
        tableBody.appendChild(tableTr);

        region.sections.forEach(section => {
            id++;
            const sectionId = id;
            const sectionKey = buildSectionKey(region, section);
            const sectionTr = document.createElement('tr');
            sectionTr.className = 'toggleTr level-2';
            sectionTr.setAttribute('data-level', '2');
            sectionTr.setAttribute('data-id', sectionId.toString());
            sectionTr.setAttribute('data-parent', regionId.toString());
            sectionTr.setAttribute('data-key', sectionKey);
            sectionTr.style.display = 'none';

            const sectionTd1 = document.createElement('td');
            const sectionPlus = document.createElement('span');
            sectionPlus.className = 'toggle';
            sectionPlus.textContent = '+';
            sectionTd1.appendChild(sectionPlus);

            const sectionTd2 = document.createElement('td');
            const sectionImg = document.createElement('img');
            sectionImg.src = icons.icon2Uri;
            sectionImg.alt = 'Icon';
            sectionImg.style.width = '16px';
            sectionImg.style.height = '16px';
            sectionImg.style.verticalAlign = 'middle';
            sectionImg.style.marginRight = '5px';
            sectionTd2.appendChild(sectionImg);
            sectionTd2.appendChild(document.createTextNode(` ${section.name} `));
            sectionTd2.style.paddingLeft = '15px';

            const sectionTd3 = document.createElement('td');
            sectionTd3.appendChild(document.createTextNode(`0x${section.startAddress.toString(16).padStart(8,'0')}`));

            const sectionTd4 = document.createElement('td');
            sectionTd4.className = 'right-align';
            sectionTd4.appendChild(document.createTextNode(formatBytes(section.size)));

            const sectionTd5 = document.createElement('td');
            sectionTd5.className = 'right-align';
            const sectionTd6 = document.createElement('td');
            sectionTd6.className = 'right-align';

            const sectionTdSelect = document.createElement('td');
            sectionTdSelect.className = 'selection-cell';

            sectionTr.appendChild(sectionTd1);
            sectionTr.appendChild(sectionTdSelect);
            sectionTr.appendChild(sectionTd2);
            sectionTr.appendChild(sectionTd3);
            sectionTr.appendChild(sectionTd4);
            sectionTr.appendChild(sectionTd5);
            sectionTr.appendChild(sectionTd6);
            tableBody.appendChild(sectionTr);

            let symbolIndex = 0;
            section.symbols.forEach(symbol => {
                id++;
                symbolIndex++;
                const pointTr = document.createElement('tr');
                pointTr.className = 'toggleTr level-3';
                pointTr.setAttribute('data-level', '3');
                pointTr.setAttribute('data-id', id.toString());
                pointTr.setAttribute('data-parent', sectionId.toString());
                pointTr.setAttribute('data-original-index', symbolIndex.toString());
                pointTr.setAttribute('data-key', `${sectionKey}::${symbol.name}::${symbol.startAddress}`);
                pointTr.style.display = 'none';

                const pointTd1 = document.createElement('td');
                const pointTd2 = document.createElement('td');
                pointTd2.className = 'symbol-name-cell';
                pointTd2.title = formatSymbolTitle(
                    symbol.name,
                    symbol.path,
                    symbol.row
                );

                const nameContent = document.createElement('div');
                nameContent.className = 'symbol-name-content';

                const symbolImg = document.createElement('img');
                symbolImg.src = icons.icon3Uri;
                symbolImg.alt = 'Icon';
                symbolImg.style.width = '16px';
                symbolImg.style.height = '16px';
                symbolImg.style.verticalAlign = 'middle';
                symbolImg.style.marginRight = '5px';
                nameContent.appendChild(symbolImg);

                if (symbol.path === '') {
                    const name = document.createElement('span');
                    name.className = 'symbol-name-text';
                    name.textContent = symbol.name;
                    nameContent.appendChild(name);
                } else {
                    const link = document.createElement('a');
                    link.className = 'source-link symbol-name-text';
                    link.href = '#';
                    link.dataset.file = symbol.path;
                    link.dataset.line = symbol.row.toString();
                    link.title = pointTd2.title;
                    link.textContent = symbol.name;
                    nameContent.appendChild(link);
                }
                pointTd2.appendChild(nameContent);
                pointTd2.style.paddingLeft = '25px';

                const pointTd3 = document.createElement('td');
                pointTd3.appendChild(document.createTextNode(`0x${symbol.startAddress.toString(16).padStart(8,'0')}`));

                const pointTd4 = document.createElement('td');
                pointTd4.className = 'right-align';
                pointTd4.appendChild(document.createTextNode(`${symbol.size} B`));

                const pointTd5 = document.createElement('td');
                pointTd5.className = 'right-align';
                const pointTd6 = document.createElement('td');
                pointTd6.className = 'right-align';

                const pointTdSelect = document.createElement('td');
                pointTdSelect.className = 'selection-cell';
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.className = 'row-select';
                checkbox.dataset.key = pointTr.getAttribute('data-key') || '';
                checkbox.checked = checkbox.dataset.key ? selectedKeys.has(checkbox.dataset.key) : false;
                pointTdSelect.appendChild(checkbox);

                pointTr.appendChild(pointTd1);
                pointTr.appendChild(pointTdSelect);
                pointTr.appendChild(pointTd2);
                pointTr.appendChild(pointTd3);
                pointTr.appendChild(pointTd4);
                pointTr.appendChild(pointTd5);
                pointTr.appendChild(pointTd6);
                tableBody.appendChild(pointTr);
            });
        });
    });
}

function parseSizeToBytes(sizeText: string): number {
    const match = sizeText.match(/([\d.]+)\s*(B|KB|MB|GB|TB)?/i);
    if (!match) {
      return 0;
    }

    const value = parseFloat(match[1]);
    const unit = (match[2] || 'B').toUpperCase();
    const multipliers: Record<string, number> = { 
        'B': 1, 
        'KB': 1024, 
        'MB': 1024 * 1024, 
        'GB': 1024 * 1024 * 1024, 
        'TB': 1024 * 1024 * 1024 * 1024 
    };
    return value * (multipliers[unit] || 1);
}

function getColumnSelector(view: ViewMode, field: 'name' | 'address' | 'size'): string {
    if (view === 'table') {
        if (field === 'name') {
            return 'td:nth-child(3)';
        }
        if (field === 'address') {
            return 'td:nth-child(4)';
        }
        return 'td:nth-child(5)';
    }
    if (field === 'name') {
        return 'td:nth-child(3)';
    }
    if (field === 'address') {
        return 'td:nth-child(4)';
    }
    return 'td:nth-child(5)';
}

function performSearch(query: string, table: HTMLTableElement): void {
    if (selectedView === 'files') { renderFileMatrix(lastRegions, query); return; }
    const searchMatchCount = document.getElementById('searchMatchCount');
    const allRows = table.querySelectorAll<HTMLTableRowElement>('.toggleTr');
    const caseSensitiveBtn = document.getElementById('caseSensitive');
    const wholeWordBtn = document.getElementById('wholeWord');
    const useRegexBtn = document.getElementById('useRegex');

    const caseSensitive = caseSensitiveBtn?.classList.contains('active') ?? false;
    const wholeWord = wholeWordBtn?.classList.contains('active') ?? false;
    const useRegex = useRegexBtn?.classList.contains('active') ?? false;

    table.querySelectorAll<HTMLElement>('.search-highlight').forEach((el: HTMLElement) => {
        el.classList.remove('search-highlight');
    });

    let matchCount = 0;
    const normalizedQuery = query.trim();
    const hasQuery = normalizedQuery.length > 0;
    const isTableViewTable = table === viewConfigs.table.table;
    const hasSelectionFilter = showSelectedOnly;
    const currentViewMode: ViewMode = isTableViewTable ? 'table' : 'classic';
    const nameSelector = getColumnSelector(currentViewMode, 'name');

    if (!hasQuery && !hasSelectionFilter) {
        syncExpandedState();
        if (searchMatchCount) {
            searchMatchCount.textContent = '';
        }
        scheduleColumnLayout(currentViewMode);
        return;
    }

    let matcher: (text: string) => boolean;
    try {
        matcher = createTextMatcher(normalizedQuery, {
            caseSensitive,
            wholeWord,
            useRegex
        });
    } catch (e) {
        if (searchMatchCount) {
          searchMatchCount.textContent = 'Invalid regex';
        }
        scheduleColumnLayout(currentViewMode);
        return;
    }

    const parentsToShow = new Set<string>();

    const matchesSelection = (row: HTMLTableRowElement): boolean => {
        if (!hasSelectionFilter || hasQuery) {
            return true;
        }
        const rowKey = row.getAttribute('data-key') || '';
        return rowKey ? selectedKeys.has(rowKey) : false;
    };

    allRows.forEach((row: HTMLTableRowElement) => {
        const htmlRow = row as HTMLElement;
        const level = parseInt(htmlRow.getAttribute('data-level') || '0', 10);
        if (level === 3) {
            const nameCell = htmlRow.querySelector(nameSelector);
            const symbolName = nameCell ? nameCell.textContent?.trim() || '' : '';
            const matchesQuery = hasQuery ? matcher(symbolName) : true;
            if (matchesQuery && matchesSelection(row)) {
                matchCount++;
                htmlRow.style.display = '';
                if (hasQuery) {
                    nameCell?.classList.add('search-highlight');
                }

                const sectionId = htmlRow.getAttribute('data-parent');
                if (sectionId) {
                  parentsToShow.add(sectionId);
                }

                const sectionRow = table.querySelector(`tr[data-id="${sectionId}"]`);
                if (sectionRow) {
                    const regionId = sectionRow.getAttribute('data-parent');
                    if (regionId) {
                      parentsToShow.add(regionId);
                    }
                }
            } else {
                htmlRow.style.display = 'none';
            }
        }
    });

    allRows.forEach((row: HTMLTableRowElement) => {
        const htmlRow = row as HTMLElement;
        const level = parseInt(htmlRow.getAttribute('data-level') || '0', 10);
        const id = htmlRow.getAttribute('data-id') || '';
        const toggle = htmlRow.querySelector('.toggle');

        if (level === 1) {
            if (parentsToShow.has(id)) {
                htmlRow.style.display = '';
                if (toggle) {
                  toggle.textContent = '−';
                }
            } else {
                htmlRow.style.display = 'none';
                if (toggle) {
                  toggle.textContent = '+';
                }
            }
        } else if (level === 2) {
            if (parentsToShow.has(id)) {
                htmlRow.style.display = '';
                if (toggle) {
                  toggle.textContent = '−';
                }
            } else {
                htmlRow.style.display = 'none';
                if (toggle) {
                  toggle.textContent = '+';
                }
            }
        }
    });

    if (searchMatchCount) {
        if (hasQuery) {
            searchMatchCount.textContent = matchCount > 0
                ? 'Found: ' + matchCount + ' symbols'
                : 'No matches';
        } else if (hasSelectionFilter) {
            searchMatchCount.textContent = matchCount > 0
                ? 'Selected: ' + matchCount + ' symbols'
                : 'No matches';
        } else {
            searchMatchCount.textContent = '';
        }
    }
    scheduleColumnLayout(currentViewMode);
}

let tooltipTimeout: ReturnType<typeof setTimeout> | null = null;

function showTemporaryTooltip(anchor: HTMLElement, message: string, timeoutMs = 3000): void {
    let tooltip = document.getElementById('selectionTooltip') as HTMLDivElement | null;
    if (!tooltip) {
        tooltip = document.createElement('div');
        tooltip.id = 'selectionTooltip';
        tooltip.className = 'tooltip-bubble';
        document.body.appendChild(tooltip);
    }

    tooltip.textContent = message;
    tooltip.classList.add('is-visible');

    const anchorRect = anchor.getBoundingClientRect();
    const scrollX = window.scrollX || document.documentElement.scrollLeft;
    const scrollY = window.scrollY || document.documentElement.scrollTop;

    tooltip.style.left = `${anchorRect.left + scrollX}px`;
    tooltip.style.top = `${anchorRect.bottom + scrollY + 6}px`;

    if (tooltipTimeout) {
        clearTimeout(tooltipTimeout);
    }
    tooltipTimeout = setTimeout(() => {
        tooltip?.classList.remove('is-visible');
    }, timeoutMs);
}

function applySorting(field: string, isAscending: boolean, tableBody: HTMLTableSectionElement, view: ViewMode): void {
    const allRows = Array.from(tableBody.querySelectorAll<HTMLTableRowElement>('.toggleTr'));
    const nameSelector = getColumnSelector(view, 'name');
    const addressSelector = getColumnSelector(view, 'address');
    const sizeSelector = getColumnSelector(view, 'size');

    interface RegionGroup {
        row: HTMLTableRowElement;
        sections: SectionGroup[];
    }
    interface SectionGroup {
        row: HTMLTableRowElement;
        symbols: HTMLTableRowElement[];
    }

    const regions: RegionGroup[] = [];
    let currentRegion: RegionGroup | null = null;
    let currentSection: SectionGroup | null = null;

    allRows.forEach((row: HTMLTableRowElement) => {
        const level = parseInt(row.getAttribute('data-level') || '0', 10);
        if (level === 1) {
            currentRegion = { row: row, sections: [] };
            regions.push(currentRegion);
            currentSection = null;
        } else if (level === 2 && currentRegion) {
            currentSection = { row: row, symbols: [] };
            currentRegion.sections.push(currentSection);
        } else if (level === 3 && currentSection) {
            currentSection.symbols.push(row);
        }
    });

    regions.forEach(region => {
        region.sections.forEach(section => {
            section.symbols.sort((a, b) => {
                if (field === 'original') {
                    const valA = parseInt(a.getAttribute('data-original-index') || '0', 10);
                    const valB = parseInt(b.getAttribute('data-original-index') || '0', 10);
                    return valA - valB;
                }
                if (field === 'name') {
                    const valA = (a.querySelector(nameSelector)?.textContent?.trim() || '').toLowerCase();
                    const valB = (b.querySelector(nameSelector)?.textContent?.trim() || '').toLowerCase();
                    return isAscending ? valA.localeCompare(valB) : valB.localeCompare(valA);
                }
                if (field === 'address') {
                    const addrTextA = a.querySelector(addressSelector)?.textContent?.trim() || '';
                    const addrTextB = b.querySelector(addressSelector)?.textContent?.trim() || '';
                    const valA = parseInt(addrTextA, 16) || 0;
                    const valB = parseInt(addrTextB, 16) || 0;
                    return isAscending ? valA - valB : valB - valA;
                }
                if (field === 'size') {
                    const sizeTextA = a.querySelector(sizeSelector)?.textContent?.trim() || '';
                    const sizeTextB = b.querySelector(sizeSelector)?.textContent?.trim() || '';
                    const valA = parseSizeToBytes(sizeTextA);
                    const valB = parseSizeToBytes(sizeTextB);
                    return isAscending ? valA - valB : valB - valA;
                }
                return 0;
            });
        });
    });

    tableBody.innerHTML = '';
    let newId = 0;
    regions.forEach(region => {
        newId++;
        const regionId = newId;
        region.row.setAttribute('data-id', regionId.toString());
        tableBody.appendChild(region.row);

        region.sections.forEach(section => {
            newId++;
            const sectionId = newId;
            section.row.setAttribute('data-id', sectionId.toString());
            section.row.setAttribute('data-parent', regionId.toString());
            tableBody.appendChild(section.row);

            section.symbols.forEach(symbol => {
                newId++;
                symbol.setAttribute('data-id', newId.toString());
                symbol.setAttribute('data-parent', sectionId.toString());
                tableBody.appendChild(symbol);
            });
        });
    });
}

function applyExpandedState(table: HTMLTableElement): void {
    const rows = table.querySelectorAll<HTMLTableRowElement>('.toggleTr');
    const regionExpandedById = new Map<string, boolean>();
    const sectionExpandedById = new Map<string, boolean>();

    rows.forEach((row: HTMLTableRowElement) => {
        const level = parseInt(row.getAttribute('data-level') || '0', 10);
        const rowId = row.getAttribute('data-id') || '';
        const rowKey = row.getAttribute('data-key') || '';
        const toggle = row.querySelector('.toggle');

        if (level === 1) {
            const isExpanded = rowKey ? expandedKeys.has(rowKey) : false;
            regionExpandedById.set(rowId, isExpanded);
            row.style.display = '';
            if (toggle) {
                toggle.textContent = isExpanded ? '−' : '+';
            }
        } else if (level === 2) {
            const parentId = row.getAttribute('data-parent') || '';
            const parentExpanded = regionExpandedById.get(parentId) ?? false;
            const isExpanded = parentExpanded && (rowKey ? expandedKeys.has(rowKey) : false);
            sectionExpandedById.set(rowId, isExpanded);
            row.style.display = parentExpanded ? '' : 'none';
            if (toggle) {
                toggle.textContent = isExpanded ? '−' : '+';
            }
        } else if (level === 3) {
            const parentId = row.getAttribute('data-parent') || '';
            const parentExpanded = sectionExpandedById.get(parentId) ?? false;
            row.style.display = parentExpanded ? '' : 'none';
        }
    });
}

function syncExpandedState(): void {
    (Object.keys(viewConfigs) as ViewMode[]).forEach(view => {
        const table = viewConfigs[view].table;
        if (table) {
            applyExpandedState(table);
        }
    });
}

function clearRowSelection(): void {
    (Object.keys(viewConfigs) as ViewMode[]).forEach(view => {
        const table = viewConfigs[view].table;
        if (!table) {
            return;
        }
        table.querySelectorAll<HTMLTableRowElement>('tr.row-selected').forEach(row => {
            row.classList.remove('row-selected');
        });
    });
    selectedRowKey = null;
}

function syncSelectionCheckboxes(): void {
    (Object.keys(viewConfigs) as ViewMode[]).forEach(view => {
        const table = viewConfigs[view].table;
        if (!table) {
            return;
        }
        table.querySelectorAll<HTMLInputElement>('input.row-select').forEach(input => {
            const rowKey = input.dataset.key;
            input.checked = rowKey ? selectedKeys.has(rowKey) : false;
        });
    });
}

function setRowSelection(row: HTMLTableRowElement | null): void {
    clearRowSelection();
    if (!row) {
        return;
    }
    row.classList.add('row-selected');
    selectedRowKey = row.getAttribute('data-key') || null;
}

function syncRowSelection(): void {
    const key = selectedRowKey;
    if (!key) {
        return;
    }
    (Object.keys(viewConfigs) as ViewMode[]).forEach(view => {
        const table = viewConfigs[view].table;
        if (!table) {
            return;
        }
        const row = findByKey(
            table.querySelectorAll<HTMLTableRowElement>('tr[data-key]'),
            key,
            candidate => candidate.dataset.key
        );
        if (row) {
            row.classList.add('row-selected');
        }
    });
}

function updateSortIndicators(view: ViewMode, sortState: SortState): void {
    const config = viewConfigs[view];
    const table = config.table;
    if (!table) {
        return;
    }

    table.querySelectorAll<HTMLElement>('.sort-indicator').forEach((indicator: HTMLElement) => {
        indicator.textContent = '↕';
        indicator.classList.remove('active');
    });

    table.querySelectorAll<HTMLButtonElement>('.sort-button').forEach((button: HTMLButtonElement) => {
        button.dataset.active = 'false';
        button.textContent = '⇅';
    });

    if (sortState.field) {
        const indicator = table.querySelector<HTMLElement>('#sort-' + sortState.field);
        if (indicator) {
            indicator.textContent = sortState.isAscending ? '↑' : '↓';
            indicator.classList.add('active');
        }

        const button = table.querySelector<HTMLButtonElement>(`.sort-button[data-sort-key="${sortState.field}"]`);
        if (button) {
            button.dataset.active = 'true';
            button.textContent = sortState.isAscending ? '▲' : '▼';
        }
    }
}

function attachTableHandlers(view: ViewMode): void {
    const config = viewConfigs[view];
    const table = config.table;
    const body = config.body;
    const head = config.head;

    if (!table || !body || !head) {
        return;
    }

    head.querySelectorAll<HTMLElement>('.sortable-header').forEach((header: HTMLElement) => {
        header.addEventListener('click', () => {
            const field = header.getAttribute('data-sort');
            if (!field) {
              return;
            }

            const sortState = sortStates[view];
            if (sortState.field === field) {
                if (sortState.isAscending) {
                    sortState.isAscending = false;
                } else {
                    sortState.field = null;
                    sortState.isAscending = true;
                    updateSortIndicators(view, sortState);
                    applySorting('original', sortState.isAscending, body, view);
                    return;
                }
            } else {
                sortState.field = field;
                sortState.isAscending = true;
            }

            updateSortIndicators(view, sortState);
            applySorting(field, sortState.isAscending, body, view);
        });
    });

    table.addEventListener('click', (e: MouseEvent) => {
        const target = e.target as HTMLElement;
        const sourceLink = target.closest('.source-link') as HTMLAnchorElement | null;
        const clickedRow = target.closest('tr.toggleTr') as HTMLTableRowElement | null;
        const selectionInput = target.closest('input.row-select') as HTMLInputElement | null;

        if (clickedRow) {
            setRowSelection(clickedRow);
            syncRowSelection();
        }

        if (sourceLink) {
            e.preventDefault();
            const scrollContainer = document.getElementById('scroll-container') as HTMLElement;
            const scrollTop = scrollContainer.scrollTop;
            vscode.postMessage({
                command: 'openFile',
                filePath: sourceLink.dataset.file,
                lineNumber: parseInt(sourceLink.dataset.line || '0', 10),
                scrollTop: scrollTop
            });
            return;
        }

        if (selectionInput) {
            const rowKey = selectionInput.dataset.key;
            if (rowKey) {
                if (selectionInput.checked) {
                    selectedKeys.add(rowKey);
                } else {
                    selectedKeys.delete(rowKey);
                }
            }
            syncSelectionCheckboxes();
            if (showSelectedOnly) {
                const tableElement = viewConfigs[currentView].table;
                if (tableElement) {
                    const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
                    performSearch(searchInput?.value ?? '', tableElement);
                }
            }
        }

        const toggleSpan = target.closest('.toggle');
        const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;

        if (searchInput && searchInput.value) {
            return;
        }

        if (toggleSpan) {
            const tr = toggleSpan.closest('tr');
            if (!tr) {
              return;
            }

            const parentId = tr.getAttribute('data-id');
            const rowKey = tr.getAttribute('data-key') || '';
            const rowLevel = parseInt(tr.getAttribute('data-level') || '0', 10);
            const childRows = table.querySelectorAll<HTMLTableRowElement>(`tr[data-parent="${parentId}"]`);

            childRows.forEach((child: HTMLTableRowElement) => {
                const htmlChild = child as HTMLElement;
                htmlChild.style.display = htmlChild.style.display === 'none' ? '' : 'none';
                
                if (htmlChild.style.display === 'none') {
                    const toggle = htmlChild.querySelector('.toggle');
                    if (toggle) {
                      toggle.textContent = '+';
                    }
                }

                const childId = child.getAttribute('data-id');
                const childLevel = parseInt(child.getAttribute('data-level') || '0', 10);

                if (htmlChild.style.display === 'none' && childLevel === 2) {
                    const grandChildRows = table.querySelectorAll<HTMLTableRowElement>(`tr[data-parent="${childId}"]`);
                    grandChildRows.forEach((grandChild: HTMLTableRowElement) => {
                        const htmlGrandChild = grandChild as HTMLElement;
                        if (htmlGrandChild.style.display !== 'none') {
                            htmlGrandChild.style.display = 'none';
                        }
                    });
                }
            });

            toggleSpan.textContent = toggleSpan.textContent === '+' ? '−' : '+';
            if (rowKey && rowLevel <= 2) {
                if (toggleSpan.textContent === '−') {
                    expandedKeys.add(rowKey);
                } else {
                    expandedKeys.delete(rowKey);
                }
                syncExpandedState();
            }
            scheduleColumnLayout(view);
        }
    });
}

function updateSelectionToggleLabel(): void {
    const button = document.getElementById('toggleSelectionButton');
    if (button) { button.textContent = (selectedView === 'files' ? showSelectedFilesOnly : showSelectedOnly) ? 'Show All' : 'Show Selected'; }
}

function setView(nextView: SelectedView): void {
    selectedView = nextView;
    if (nextView !== 'files') { currentView = nextView; }
    vscode.setState({ view: selectedView });
    const filesActive = selectedView === 'files';
    document.getElementById('filesView')?.classList.toggle('is-hidden', !filesActive);
    updateSelectionToggleLabel();
    const input = document.getElementById('searchInput') as HTMLInputElement | null;
    if (input) { input.placeholder = filesActive ? 'Search files or symbols...' : 'Search symbols...'; }
    updateResetColumnWidthsButton();
    document.body.classList.toggle('classic-view', selectedView === 'classic');
    document.body.classList.toggle('table-view', selectedView === 'table');
    viewConfigs.classic.container?.classList.toggle('is-hidden', selectedView !== 'classic');
    viewConfigs.table.container?.classList.toggle('is-hidden', selectedView !== 'table');
    renderTables(lastRegions);
    if (filesActive) { return; }

    const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
    if (searchInput && searchInput.value) {
        const table = viewConfigs[currentView].table;
        if (table) {
            performSearch(searchInput.value.trim(), table);
        }
    } else if (currentView === 'table') {
        const table = viewConfigs.table.table;
        if (table) {
            performSearch('', table);
        }
    }
    syncRowSelection();
    syncSelectionCheckboxes();
}

function renderTables(regions: Region[]): void {
    if (selectedView === 'files') {
        resetTableRegions(viewConfigs.classic.body);
        resetTableRegions(viewConfigs.table.body);
        const query = (document.getElementById('searchInput') as HTMLInputElement | null)?.value ?? '';
        renderFileMatrix(regions, query);
        return;
    }
    document.getElementById('filesHead')?.replaceChildren();
    document.getElementById('filesBody')?.replaceChildren();
    document.getElementById('filesFoot')?.replaceChildren();
    const icons = getIconUris();
    const views = Object.keys(viewConfigs) as ViewMode[];
    const plan = createSingleViewRenderPlan(views, currentView);
    plan.clear.forEach(view => resetTableRegions(viewConfigs[view].body));

    const config = viewConfigs[plan.render];
    if (config.body) {
        resetTableRegions(config.body);
        fillTableRegions(regions, config.body, icons);
        const sort = getStoredSortDirective(sortStates[plan.render]);
        if (sort) {
            applySorting(sort.field, sort.isAscending, config.body, plan.render);
        }
        updateSortIndicators(plan.render, sortStates[plan.render]);
    }
    syncExpandedState();
    syncRowSelection();
    syncSelectionCheckboxes();
    scheduleColumnLayout(plan.render);
}

function shortFileName(name: string): string {
    return name.replace(/\\/g, '/').split('/').pop() ?? name;
}

function renderFileMatrix(regions: Region[], query: string): void {
    const head = document.getElementById('filesHead');
    const body = document.getElementById('filesBody');
    const foot = document.getElementById('filesFoot');
    const count = document.getElementById('searchMatchCount');
    if (!head || !body || !foot) { return; }
    head.replaceChildren();
    body.replaceChildren();
    foot.replaceChildren();
    if (matrixInput !== regions) { cachedMatrix = undefined; matrixInput = regions; }
    if (regions.length === 0) {
        if (count) { count.textContent = ''; }
        return;
    }
    const matrix = cachedMatrix ?? (cachedMatrix = buildFileRegionMatrix(regions));
    const validKeys = new Set(matrix.rows.map(row => row.key));
    for (const key of selectedFiles) {
        if (!validKeys.has(key)) { selectedFiles.delete(key); }
    }
    if (!selectedFiles.size) { showSelectedFilesOnly = false; }
    updateSelectionToggleLabel();
    const sortIndex = matrix.columns.findIndex(column => column.key === fileSort.field);
    if (sortIndex < 0 && fileSort.field !== 'name') { fileSort = { field: 'name', ascending: true }; }
    const labels = new Map<string, number>();
    for (const row of matrix.rows) {
        const label = shortFileName(row.name);
        labels.set(label, (labels.get(label) ?? 0) + 1);
    }
    const displayName = (name: string): string => {
        const label = shortFileName(name);
        return (labels.get(label) ?? 0) > 1 ? name : label;
    };
    const rows = [...matrix.rows].sort((a, b) => {
        if (fileSort.field === 'name') {
            if (a.key === 'unattributed') { return b.key === 'unattributed' ? 0 : 1; }
            if (b.key === 'unattributed') { return -1; }
            return displayName(a.name).localeCompare(displayName(b.name)) * (fileSort.ascending ? 1 : -1);
        }
        const difference = a.cells[sortIndex].bytes - b.cells[sortIndex].bytes;
        return difference * (fileSort.ascending ? 1 : -1) || a.name.localeCompare(b.name);
    });
    const header = document.createElement('tr');
    const appendHeader = (label: string, field: string, title: string) => {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.title = title;
        const selected = fileSort.field === field;
        cell.setAttribute('aria-sort', selected ? (fileSort.ascending ? 'ascending' : 'descending') : 'none');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.fileSort = field;
        button.textContent = label + (selected ? (fileSort.ascending ? ' ▲' : ' ▼') : ' ↕');
        button.addEventListener('click', () => {
            fileSort = { field, ascending: selected ? !fileSort.ascending : field === 'name' };
            renderFileMatrix(lastRegions, (document.getElementById('searchInput') as HTMLInputElement | null)?.value ?? '');
        });
        cell.appendChild(button);
        header.appendChild(cell);
    };
    appendHeader('File', 'name', 'Source file or linked object/archive member');
    const clear = document.createElement('button');
    clear.className = 'file-clear-selection';
    clear.type = 'button';
    clear.textContent = '✕';
    clear.title = 'Clear file selection';
    clear.setAttribute('aria-label', 'Clear file selection');
    clear.disabled = selectedFiles.size === 0;
    clear.addEventListener('click', () => {
        selectedFiles.clear();
        showSelectedFilesOnly = false;
        renderFileMatrix(lastRegions, query);
        document.getElementById('toggleSelectionButton')?.focus();
    });
    header.cells[0].appendChild(clear);
    for (const column of matrix.columns) {
        appendHeader(column.name, column.key, `Origin: 0x${column.startAddress.toString(16)} | Capacity: ${column.size} B`);
    }
    head.appendChild(header);

    let matcher: (text: string) => boolean;
    const search = query.trim();
    if (count) { count.textContent = ''; }
    try {
        matcher = createTextMatcher(search, {
            caseSensitive: document.getElementById('caseSensitive')?.classList.contains('active') ?? false,
            wholeWord: document.getElementById('wholeWord')?.classList.contains('active') ?? false,
            useRegex: document.getElementById('useRegex')?.classList.contains('active') ?? false,
        });
    } catch {
        if (count) { count.textContent = 'Invalid regex'; }
        matcher = () => false;
    }
    const appendSource = (cell: HTMLTableCellElement, text: string, source?: string, line = 1): void => {
        if (!source) { cell.appendChild(document.createTextNode(text)); return; }
        const link = document.createElement('a');
        link.textContent = text;
        link.href = '#';
        link.addEventListener('click', event => {
            event.preventDefault();
            const scrollTop = document.getElementById('scroll-container')?.scrollTop ?? 0;
            vscode.postMessage({ command: 'openFile', filePath: source, lineNumber: Math.max(1, line), scrollTop });
        });
        cell.appendChild(link);
    };
    const appendBytes = (row: HTMLTableRowElement, bytes: number, title = ''): void => {
        const cell = row.insertCell();
        cell.textContent = bytes + ' B';
        cell.classList.toggle('file-zero', bytes === 0);
        cell.title = title;
    };
    let visible = 0;
    for (const item of rows) {
        if (showSelectedFilesOnly && !selectedFiles.has(item.key)) { continue; }
        const fileMatches = !search || matcher(item.name) || matcher(displayName(item.name)) || item.objects.some(matcher);
        const matchingDetails = search ? item.details.filter(detail => matcher(detail.name) || matcher(detail.section)) : [];
        if (!fileMatches && matchingDetails.length === 0) { continue; }
        visible++;
        const row = document.createElement('tr');
        row.dataset.fileKey = item.key;
        row.classList.toggle('file-unattributed', item.key === 'unattributed');
        const name = row.insertCell();
        name.title = [item.name, ...item.objects.filter(object => object !== item.name)].join('\n');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'file-select';
        check.dataset.fileKey = item.key;
        check.checked = selectedFiles.has(item.key);
        check.setAttribute('aria-label', 'Select ' + displayName(item.name));
        check.addEventListener('change', () => {
            if (check.checked) { selectedFiles.add(item.key); } else { selectedFiles.delete(item.key); }
            if (!selectedFiles.size) { showSelectedFilesOnly = false; }
            renderFileMatrix(lastRegions, query);
            const next = Array.from(document.querySelectorAll<HTMLInputElement>('#filesBody .file-select'))
                .find(input => input.dataset.fileKey === item.key);
            (next ?? document.getElementById('toggleSelectionButton'))?.focus();
        });
        name.appendChild(check);
        row.classList.toggle('file-selected', check.checked);
        const expanded = expandedFiles.has(item.key) || (!fileMatches && matchingDetails.length > 0);
        if (item.details.length > 0) {
            const toggle = document.createElement('button');
            toggle.className = 'file-expand';
            toggle.type = 'button';
            toggle.textContent = expanded ? '▾' : '▸';
            toggle.setAttribute('aria-expanded', String(expanded));
            toggle.setAttribute('aria-label', (expanded ? 'Collapse ' : 'Expand ') + displayName(item.name));
            toggle.disabled = !fileMatches;
            toggle.addEventListener('click', () => {
                if (expandedFiles.has(item.key)) { expandedFiles.delete(item.key); } else { expandedFiles.add(item.key); }
                renderFileMatrix(lastRegions, (document.getElementById('searchInput') as HTMLInputElement | null)?.value ?? '');
            });
            name.appendChild(toggle);
        }
        appendSource(name, displayName(item.name), item.source);
        for (const contribution of item.cells) {
            appendBytes(row, contribution.bytes, Object.entries(contribution.sections).map(([name, bytes]) => name + ': ' + bytes + ' B').join('\n'));
        }
        body.appendChild(row);
        if (!expanded) { continue; }
        const details = [...(fileMatches ? item.details : matchingDetails)].sort((a, b) => {
            if (a.remainder !== b.remainder) { return a.remainder ? 1 : -1; }
            const byName = a.name.localeCompare(b.name);
            if (fileSort.field === 'name') { return byName * (fileSort.ascending ? 1 : -1); }
            return (a.bytes[sortIndex] - b.bytes[sortIndex]) * (fileSort.ascending ? 1 : -1) || byName;
        });
        for (const detail of details) {
            const child = document.createElement('tr');
            child.className = 'file-detail' + (detail.remainder ? ' file-remainder' : '');
            child.dataset.parentFile = item.key;
            const symbol = child.insertCell();
            symbol.title = detail.description;
            appendSource(symbol, detail.name, detail.source, detail.line);
            for (const bytes of detail.bytes) { appendBytes(child, bytes, detail.description); }
            body.appendChild(child);
        }
    }
    if (selectedFiles.size > 0) {
        const selected = document.createElement('tr');
        selected.className = 'file-selected-total';
        selected.insertCell().textContent = `Selected total (${selectedFiles.size})`;
        for (const bytes of selectedFileTotals(matrix, selectedFiles)) {
            selected.insertCell().textContent = bytes + ' B';
        }
        foot.appendChild(selected);
    }
    const total = document.createElement('tr');
    total.insertCell().textContent = search || showSelectedFilesOnly || selectedFiles.size ? 'Total (all files)' : 'Total';
    for (const bytes of matrix.totals) { total.insertCell().textContent = bytes + ' B'; }
    foot.appendChild(total);
    if (count && count.textContent !== 'Invalid regex') {
        const label = visible === 1 ? 'file' : 'files';
        count.textContent = search ? (visible ? `Found: ${visible} ${label}` : 'No matches') : showSelectedFilesOnly ? `Selected: ${visible} ${label}` : '';
    }
}

function showAnalysisStatus(message?: string, level: 'error' | 'warning' = 'error'): void {
    const status = document.getElementById('analysisStatus');
    if (!status) {
        return;
    }
    status.textContent = message ?? '';
    status.classList.toggle('is-hidden', !message);
    status.classList.toggle('is-warning', Boolean(message) && level === 'warning');
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    vscode.postMessage({ command: 'requestRefresh' });

    const refreshButton = document.getElementById('refreshButton');
    const refreshPathsButton = document.getElementById('refreshPathsButton');
    const viewSelect = document.getElementById('viewSelect') as HTMLSelectElement | null;
    const resetColumnWidthsButton = document.getElementById('resetColumnWidthsButton') as HTMLButtonElement | null;
    const toggleSelectionButton = document.getElementById('toggleSelectionButton') as HTMLButtonElement | null;
    const clearSelectionButton = document.getElementById('clearSelectionButton') as HTMLButtonElement | null;
    const clearSelectionButtonClassic = document.getElementById('clearSelectionButtonClassic') as HTMLButtonElement | null;

    refreshButton?.addEventListener('click', () => {
        vscode.postMessage({ command: 'requestRefresh' });
    });

    refreshPathsButton?.addEventListener('click', () => {
        vscode.postMessage({ command: 'refreshPaths' });
    });

    viewSelect?.addEventListener('change', () => {
        const nextView = viewSelect.value;
        setView(nextView === 'table' || nextView === 'files' ? nextView : 'classic');
    });

    resetColumnWidthsButton?.addEventListener('click', () => {
        delete currentColumnLayouts[currentView];
        saveColumnLayout(currentView, null);
        updateResetColumnWidthsButton();
        scheduleColumnLayout(currentView);
    });


    toggleSelectionButton?.addEventListener('click', () => {
        if (selectedView === 'files') {
            if (!showSelectedFilesOnly && !selectedFiles.size) {
                showTemporaryTooltip(toggleSelectionButton, 'Select at least one file to use Show Selected.');
                return;
            }
            showSelectedFilesOnly = !showSelectedFilesOnly;
            const query = (document.getElementById('searchInput') as HTMLInputElement | null)?.value ?? '';
            renderFileMatrix(lastRegions, query);
            return;
        }
        const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
        const hasSearchQuery = (searchInput?.value ?? '').trim().length > 0;

        if (!showSelectedOnly) {
            if (hasSearchQuery) {
                if (toggleSelectionButton) {
                    showTemporaryTooltip(toggleSelectionButton, 'Clear the search box to show selected items.');
                }
                return;
            }
            if (selectedKeys.size === 0) {
                if (toggleSelectionButton) {
                    showTemporaryTooltip(toggleSelectionButton, 'Select at least one item in the Sel column to use Show Selected.');
                }
                return;
            }
        }

        showSelectedOnly = !showSelectedOnly;
        updateSelectionToggleLabel();
        const table = viewConfigs[currentView].table;
        if (table) {
            performSearch(searchInput?.value ?? '', table);
        }
    });

    const clearSelection = () => {
        selectedKeys.clear();
        const table = viewConfigs.table.table;
        if (table) {
            table.querySelectorAll<HTMLInputElement>('input.row-select').forEach(input => {
                input.checked = false;
            });
        }
        syncSelectionCheckboxes();
        if (showSelectedOnly) {
            const tableElement = viewConfigs[currentView].table;
            if (tableElement) {
                const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
                performSearch(searchInput?.value ?? '', tableElement);
            }
        }
    };

    clearSelectionButton?.addEventListener('click', clearSelection);
    clearSelectionButtonClassic?.addEventListener('click', clearSelection);

    const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
    const caseSensitiveBtn = document.getElementById('caseSensitive');
    const wholeWordBtn = document.getElementById('wholeWord');
    const useRegexBtn = document.getElementById('useRegex');

    let searchTimeout: ReturnType<typeof setTimeout>;

    searchInput?.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
            if (selectedView !== 'files' && showSelectedOnly && searchInput.value.trim().length > 0) {
                showSelectedOnly = false;
                updateSelectionToggleLabel();
            }
            const table = viewConfigs[currentView].table;
            if (table) {
                performSearch(searchInput.value.trim(), table);
            }
        }, 200);
    });

    searchInput?.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            searchInput.value = '';
            const table = viewConfigs[currentView].table;
            if (table) {
                performSearch('', table);
            }
        }
    });

    [caseSensitiveBtn, wholeWordBtn, useRegexBtn].forEach(btn => {
        btn?.addEventListener('click', () => {
            btn.classList.toggle('active');
            if (searchInput) {
              const table = viewConfigs[currentView].table;
              if (table) {
                performSearch(searchInput.value.trim(), table);
              }
            }
        });
    });

    attachTableHandlers('classic');
    attachTableHandlers('table');
    attachColumnResizers('classic');
    attachColumnResizers('table');
    if (viewSelect) { viewSelect.value = selectedView; }
    setView(selectedView);
    updateSelectionToggleLabel();

    const scrollContainer = document.getElementById('scroll-container');
    if (scrollContainer) {
        new ResizeObserver(() => scheduleColumnLayout(currentView)).observe(scrollContainer);
    }

    document.addEventListener('click', (e: MouseEvent) => {
        const target = e.target as HTMLElement;
        if (target.closest('table')) {
            return;
        }
        clearRowSelection();
    });
});

// Handle messages from extension
window.addEventListener('message', (event: MessageEvent) => {
    const message = event.data;

    switch (message.command) {
        case 'showMapData':
            const nextConfigurationKey = typeof message.configurationKey === 'string' ? message.configurationKey : '';
            if (currentConfigurationKey !== nextConfigurationKey) {
                expandedFiles.clear();
                selectedFiles.clear();
                showSelectedFilesOnly = false;
            }
            currentConfigurationKey = nextConfigurationKey;
            currentColumnLayouts = sanitizeColumnLayouts(message.columnLayouts);
            updateResetColumnWidthsButton();
            lastRegions = message.data || [];
            matrixInput = undefined;
            cachedMatrix = undefined;
            showAnalysisStatus(
                Array.isArray(message.warnings) && message.warnings.length > 0
                    ? message.warnings.join('\n')
                    : undefined,
                'warning'
            );
            selectedKeys.clear();
            showSelectedOnly = false;
            renderTables(lastRegions);
            if (message.currentBuildFolderRelativePath) {
                const folderDiv = document.getElementById('buildFolderPath');
                if (folderDiv) {
                    folderDiv.textContent = message.currentBuildFolderRelativePath;
                }
            }
            updateSelectionToggleLabel();
            const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
            if (selectedView !== 'files' && searchInput && searchInput.value) {
                const table = viewConfigs[currentView].table;
                if (table) {
                    performSearch(searchInput.value.trim(), table);
                }
            }
            break;
        case 'showAnalysisError':
            const failureState = createAnalysisFailureUiState(message.message);
            lastRegions = [];
            matrixInput = undefined;
            cachedMatrix = undefined;
            expandedKeys.clear();
            expandedFiles.clear();
            selectedFiles.clear();
            showSelectedFilesOnly = false;
            selectedKeys.clear();
            selectedRowKey = null;
            showSelectedOnly = false;
            renderTables([]);
            showAnalysisStatus(failureState.status);
            const failedBuildFolder = document.getElementById('buildFolderPath');
            if (failedBuildFolder) {
                failedBuildFolder.textContent = failureState.buildFolder;
            }
            const selectionToggle = document.getElementById('toggleSelectionButton');
            if (selectionToggle) {
                selectionToggle.textContent = failureState.selectionToggle;
            }
            const failedSearchMatchCount = document.getElementById('searchMatchCount');
            if (failedSearchMatchCount) {
                failedSearchMatchCount.textContent = failureState.searchMatchCount;
            }
            break;
        case 'restoreScroll':
            const scrollContainer = document.getElementById('scroll-container') as HTMLElement;
            scrollContainer.scrollTo(0, message.scrollTop);
            break;
    }
});

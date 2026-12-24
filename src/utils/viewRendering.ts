export interface SingleViewRenderPlan<T extends string> {
  render: T;
  clear: T[];
}

export interface StoredSortState {
  field: string | null;
  isAscending: boolean;
}

export interface SortDirective {
  field: string;
  isAscending: boolean;
}

export interface AnalysisFailureUiState {
  status: string;
  buildFolder: string;
  selectionToggle: string;
  searchMatchCount: string;
}

export function createSingleViewRenderPlan<T extends string>(
  views: readonly T[],
  activeView: T
): SingleViewRenderPlan<T> {
  return {
    render: activeView,
    clear: views.filter(view => view !== activeView),
  };
}

export function getStoredSortDirective(
  state: StoredSortState
): SortDirective | undefined {
  return state.field
    ? { field: state.field, isAscending: state.isAscending }
    : undefined;
}

export function createAnalysisFailureUiState(
  message?: string
): AnalysisFailureUiState {
  return {
    status: message || 'Build analysis failed.',
    buildFolder: 'Analysis unavailable',
    selectionToggle: 'Show Selected',
    searchMatchCount: '',
  };
}

export function formatSymbolTitle(
  name: string,
  sourcePath: string,
  sourceLine: number
): string {
  return sourcePath === '' ? name : `${name}\n${sourcePath}:${sourceLine}`;
}

export function fitColumnWidthsToMaximum(
  widths: readonly number[],
  maximumWidth: number,
  flexibleColumnIndex: number,
  minimumFlexibleWidth = 96
): number[] {
  const fitted = widths.map(width => Math.max(0, width));
  const totalWidth = fitted.reduce((total, width) => total + width, 0);

  if (totalWidth <= maximumWidth || totalWidth === 0 || maximumWidth <= 0) {
    return fitted;
  }

  const flexibleWidth = fitted[flexibleColumnIndex] ?? 0;
  const shrinkableFlexibleWidth = Math.max(
    0,
    flexibleWidth - minimumFlexibleWidth
  );
  const overflow = totalWidth - maximumWidth;
  fitted[flexibleColumnIndex] = flexibleWidth - Math.min(
    overflow,
    shrinkableFlexibleWidth
  );

  const reducedTotal = fitted.reduce((total, width) => total + width, 0);
  if (reducedTotal <= maximumWidth) {
    return fitted;
  }

  const scale = maximumWidth / reducedTotal;
  return fitted.map(width => width * scale);
}

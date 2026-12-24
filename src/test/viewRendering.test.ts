import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
  createAnalysisFailureUiState,
  createSingleViewRenderPlan,
  fitColumnWidthsToMaximum,
  formatSymbolTitle,
  getStoredSortDirective,
} from '../utils/viewRendering';

suite('single-view rendering', () => {
  test('renders only the active view and clears every hidden view', () => {
    assert.deepStrictEqual(
      createSingleViewRenderPlan(['classic', 'table'] as const, 'classic'),
      {
        render: 'classic',
        clear: ['table'],
      }
    );
  });

  test('updates the plan when the active view changes', () => {
    assert.deepStrictEqual(
      createSingleViewRenderPlan(['classic', 'table'] as const, 'table'),
      {
        render: 'table',
        clear: ['classic'],
      }
    );
  });

  test('restores an active sort after the table is rendered again', () => {
    assert.deepStrictEqual(
      getStoredSortDirective({ field: 'size', isAscending: false }),
      { field: 'size', isAscending: false }
    );
  });

  test('does not request sorting when the original order is active', () => {
    assert.strictEqual(
      getStoredSortDirective({ field: null, isAscending: true }),
      undefined
    );
  });

  test('clears transient labels when analysis fails', () => {
    assert.deepStrictEqual(
      createAnalysisFailureUiState('objdump failed'),
      {
        status: 'objdump failed',
        buildFolder: 'Analysis unavailable',
        selectionToggle: 'Show Selected',
        searchMatchCount: '',
      }
    );
  });

  test('uses the default analysis failure message', () => {
    assert.strictEqual(
      createAnalysisFailureUiState().status,
      'Build analysis failed.'
    );
  });

  test('preserves the complete symbol name in its tooltip', () => {
    const name = 'very::long::template_function<argument, another_argument>()';

    assert.strictEqual(formatSymbolTitle(name, '', 0), name);
    assert.strictEqual(
      formatSymbolTitle(name, '/workspace/src/main.cpp', 42),
      `${name}\n/workspace/src/main.cpp:42`
    );
  });

  test('caps tables at 90 percent and truncates overflowing symbol names', () => {
    const template = fs.readFileSync(
      path.resolve(__dirname, '../../resources/build-analyzer.html'),
      'utf8'
    );

    assert.match(
      template,
      /\.resizable-table\s*\{[^}]*max-width:\s*90%;[^}]*table-layout:\s*fixed;/s
    );
    assert.match(
      template,
      /\.symbol-name-text\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s
    );
  });

  test('shrinks the name column first when the table exceeds its limit', () => {
    assert.deepStrictEqual(
      fitColumnWidthsToMaximum([100, 50, 300, 100], 400, 2),
      [100, 50, 150, 100]
    );
  });

  test('scales every column only when the minimum name width cannot fit', () => {
    const fitted = fitColumnWidthsToMaximum([100, 100, 120, 100], 280, 2);
    const total = fitted.reduce((sum, width) => sum + width, 0);

    assert.ok(Math.abs(total - 280) < 0.001);
    assert.ok(fitted[0] < 100);
    assert.ok(fitted[2] < 96);
  });
});

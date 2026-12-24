import * as assert from 'assert';
import * as vscode from 'vscode';

// This runner deliberately has no Mocha dependency. The minimum extension host
// may have an older Node runtime than the current development test toolchain.
export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension('niwciu.stm32-build-analyzer-enhanced');
  assert.ok(extension, 'Extension must be available on minimum supported VS Code');
  await extension.activate();
  assert.ok(extension.isActive, 'Extension activation failed');
  const commands = await vscode.commands.getCommands(true);
  for (const command of [
    'stm32BuildAnalyzerEnhanced.openTab',
    'stm32BuildAnalyzerEnhanced.refresh',
    'stm32BuildAnalyzerEnhanced.refreshPaths',
    'stm32BuildAnalyzerEnhanced.addManualPair',
  ]) {
    assert.ok(commands.includes(command), 'Missing command: ' + command);
  }
  await vscode.commands.executeCommand('stm32BuildAnalyzerEnhanced.openTab');
  console.log('Minimum VS Code ' + vscode.version + ': extension activation and analyzer view passed');
}

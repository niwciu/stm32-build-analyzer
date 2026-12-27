import * as vscode from 'vscode';
import { BuildAnalyzerProvider } from './BuildAnalyzerProvider';
import { showCommunityInvitationOnce } from './utils/communityInvitation';
import {
  getManualBuildPairsForTarget,
  ManualBuildPair,
  validateRequiredPath,
} from './utils/manualBuildPairs';

let provider: BuildAnalyzerProvider | undefined;

export function activate(context: vscode.ExtensionContext) {
  if (isDebugEnabled()) {
    console.log('[STM32 Extension] Activating extension...');
  }

  // Startup activation is solely for the invitation. Do not start build
  // discovery, file watchers, or native tools until the analyzer is used.
  const getProvider = (): BuildAnalyzerProvider =>
    provider ??= new BuildAnalyzerProvider(context);

  context.subscriptions.push(
    vscode.commands.registerCommand('stm32BuildAnalyzerEnhanced.openTab', async () => {
      if (isDebugEnabled()) {console.log('[STM32 Extension] Command: openTab');}
      getProvider();
      await vscode.commands.executeCommand(
        'workbench.view.extension.buildAnalyzerEnhancedPanel'
      );
    }),
    vscode.commands.registerCommand('stm32BuildAnalyzerEnhanced.refresh', () => {
      if (isDebugEnabled()) {console.log('[STM32 Extension] Command: refresh');}
      return getProvider().refresh();
    }),

    vscode.commands.registerCommand('stm32BuildAnalyzerEnhanced.refreshPaths', () => {
      if (isDebugEnabled()) {console.log('[STM32 Extension] Command: refreshPaths');}
      return getProvider().fullRefresh();
    }),
    vscode.commands.registerCommand('stm32BuildAnalyzerEnhanced.addManualPair', async () => {
      if (isDebugEnabled()) {console.log('[STM32 Extension] Command: addManualPair');}
      getProvider();
      await addManualPair();
    }),

    vscode.window.registerWebviewViewProvider('buildAnalyzerEnhanced', {
      resolveWebviewView: view => getProvider().resolveWebviewView(view),
    })
  );

  if (isDebugEnabled()) {
    console.log('[STM32 Extension] Commands and WebviewViewProvider registered.');
  }

  // Never wait on the notification or require a response to use the analyzer.
  void showCommunityInvitationOnce(
    context.globalState,
    (message, action) => vscode.window.showInformationMessage(message, action),
    url => vscode.env.openExternal(vscode.Uri.parse(url))
  ).catch(error => {
    console.warn('[STM32 Extension] Unable to show or open the community invitation:', error);
  });
}

function isDebugEnabled(): boolean {
  return vscode.workspace
    .getConfiguration('stm32BuildAnalyzerEnhanced')
    .get<boolean>('debug') ?? false;
}

async function addManualPair() {
  const label = await vscode.window.showInputBox({
    prompt: 'Label for the build pair (optional)',
    placeHolder: 'Release build',
  });
  if (label === undefined) {return;}

  const folder = await vscode.window.showInputBox({
    prompt: 'Build folder path (absolute or workspace-relative)',
    placeHolder: 'build/Release',
    validateInput: validateRequiredPath,
  });
  if (!folder) {return;}

  const map = await vscode.window.showInputBox({
    prompt: 'Map file path (absolute or relative to the build folder)',
    placeHolder: 'firmware.map',
    validateInput: validateRequiredPath,
  });
  if (!map) {return;}

  const elf = await vscode.window.showInputBox({
    prompt: 'ELF file path (absolute or relative to the build folder)',
    placeHolder: 'firmware.out',
    validateInput: validateRequiredPath,
  });
  if (!elf) {return;}

  const scopePick = await vscode.window.showQuickPick(
    [
      { label: 'Workspace', target: vscode.ConfigurationTarget.Workspace },
      { label: 'User', target: vscode.ConfigurationTarget.Global },
    ],
    { placeHolder: 'Where should this manual pair be stored?' }
  );
  if (!scopePick) {return;}

  const cfg = vscode.workspace.getConfiguration('stm32BuildAnalyzerEnhanced');
  const inspected = cfg.inspect<ManualBuildPair[]>('manualBuildPairs');
  const target = scopePick.target === vscode.ConfigurationTarget.Global
    ? 'user'
    : 'workspace';
  const current = getManualBuildPairsForTarget(inspected, target);
  const next: ManualBuildPair[] = [
    ...current,
    {
      label: label?.trim() || undefined,
      folder: folder.trim(),
      map: map.trim(),
      elf: elf.trim(),
    },
  ];

  await cfg.update('manualBuildPairs', next, scopePick.target);
  const workspaceOverrideNote = target === 'user' && inspected?.workspaceValue !== undefined
    ? ' This workspace has its own manualBuildPairs setting, so the User pair is stored '
      + 'but is not active in this workspace.'
    : '';
  vscode.window.showInformationMessage(
    `STM32 Build Analyzer: manual pair added.${workspaceOverrideNote}`
  );

  if (isDebugEnabled()) {
    console.log('[STM32 Extension] Manual pair added:', next[next.length - 1]);
  }
}

export function deactivate() {
  if (provider) {
    provider.dispose();
    provider = undefined;
  }
}

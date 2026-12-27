import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Region } from '../models';
import { createNonce } from '../utils/nonce';
import { CommunityInvitation } from '../utils/communityInvitation';
import { FileCommunityInvitationStore, localInvitationStoragePath } from '../utils/communityInvitationStorage';

type ViewMode = 'classic' | 'table';
type ColumnLayouts = Record<string, Partial<Record<ViewMode, number[]>>>;

const COLUMN_LAYOUTS_STORAGE_KEY = 'buildAnalyzer.columnLayouts';
const COLUMN_COUNT = 7;

function isViewMode(value: unknown): value is ViewMode {
  return value === 'classic' || value === 'table';
}

function sanitizeWidths(value: unknown): number[] | undefined {
  if (
    !Array.isArray(value)
    || value.length !== COLUMN_COUNT
    || value.some(width =>
      typeof width !== 'number'
      || !Number.isFinite(width)
      || width <= 0
      || width > 10000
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

  const layouts: ColumnLayouts = {};
  for (const [configurationKey, storedViews] of Object.entries(value)) {
    if (!storedViews || typeof storedViews !== 'object' || Array.isArray(storedViews)) {
      continue;
    }
    const views: Partial<Record<ViewMode, number[]>> = {};
    for (const view of ['classic', 'table'] as const) {
      const widths = sanitizeWidths(
        (storedViews as Record<string, unknown>)[view]
      );
      if (widths) {
        views[view] = widths;
      }
    }
    if (Object.keys(views).length > 0) {
      layouts[configurationKey] = views;
    }
  }
  return layouts;
}

export class WebviewRenderer {
  private readonly columnLayouts: ColumnLayouts;
  private readonly communityInvitation: CommunityInvitation;
  private communityViewReady = false;
  private communityBannerWasShown = false;
  private communityOfferId?: string;
  private communityHideTimer?: ReturnType<typeof setTimeout>;
  private communityPanelHidden = false;
  private readonly communityStoragePath: string | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly view: vscode.WebviewView
  ) {
    this.columnLayouts = sanitizeColumnLayouts(
      context.workspaceState.get<unknown>(COLUMN_LAYOUTS_STORAGE_KEY)
    );
    this.communityStoragePath = localInvitationStoragePath(
      context.globalStorageUri,
      vscode.env.uiKind === vscode.UIKind.Desktop,
      vscode.env.remoteName
    );
    this.communityInvitation = new CommunityInvitation(
      context.globalState,
      url => vscode.env.openExternal(vscode.Uri.parse(url)),
      this.communityStoragePath
        ? new FileCommunityInvitationStore(this.communityStoragePath)
        : undefined
    );
  }

  private get debug(): boolean {
    return vscode.workspace
      .getConfiguration('stm32BuildAnalyzerEnhanced')
      .get<boolean>('debug') ?? false;
  }

  public init(): void {
    this.view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri]
    };

    // Register the listener before the HTML loads so its ready message cannot be missed.
    this.view.webview.onDidReceiveMessage(msg => {
      if (this.debug) {
        console.log(`[STM32 Webview] Received message:`, msg);
      }

      switch (msg.command) {
        case 'communityInvitationReady':
          this.communityViewReady = true;
          this.offerCommunityInvitation();
          break;
        case 'communityInvitationRendered':
          this.recordCommunityResult(this.communityInvitation.rendered(msg.offerId));
          break;
        case 'communityInvitationDismiss':
          this.recordCommunityResult(this.communityInvitation.dismiss(msg.offerId));
          break;
        case 'communityInvitationJoin':
          this.recordCommunityResult(this.communityInvitation.join(msg.offerId));
          break;
        case 'requestRefresh':
          vscode.commands.executeCommand('stm32BuildAnalyzerEnhanced.refresh');
          break;
        case 'refreshPaths':
          vscode.commands.executeCommand('stm32BuildAnalyzerEnhanced.refreshPaths');
          break;
        case 'openFile':
          this.openFile(msg.filePath, msg.lineNumber, msg.scrollTop);
          break;
        case 'saveColumnLayout':
          this.saveColumnLayout(
            msg.configurationKey,
            msg.view,
            msg.widths
          );
          break;
      }
    });
    this.view.onDidDispose(() => {
      clearTimeout(this.communityHideTimer);
      this.disposeCommunityInvitation();
    });
    this.view.onDidChangeVisibility(() => this.communityVisibilityChanged());

    this.view.webview.html = this.getHtml();
    if (this.debug) {
      console.log('[STM32 Webview] Initialized webview with HTML and options.');
      console.log('[STM32 Webview] Community invitation file-backed storage:', Boolean(this.communityStoragePath), this.context.globalStorageUri.scheme);
    }
  }

  private recordCommunityResult(result: Promise<boolean>): void {
    void result.then(committed => {
      if (this.debug) {
        console.log('[STM32 Webview] Community invitation confirmed:', committed);
      }
      if (committed) {
        this.communityBannerWasShown = true;
        if (this.communityPanelHidden) {
          this.hideCommunityInvitation();
        }
      }
    }).catch(error => console.warn('[STM32 Webview] Community invitation action encountered an error:', error));
  }

  private communityVisibilityChanged(): void {
    if (this.debug) {
      console.log('[STM32 Webview] Community view visibility:', this.view.visible);
    }
    clearTimeout(this.communityHideTimer);
    this.communityHideTimer = undefined;
    if (this.view.visible) {
      if (this.communityPanelHidden) {
        this.communityPanelHidden = false;
        this.hideCommunityInvitation();
      }
      this.offerCommunityInvitation();
      return;
    }
    // A layout transition (such as maximizing the existing panel) can briefly
    // change visibility without actually closing the analyzer. Keep the same
    // banner in that case, but consume/hide it on an ordinary panel closure.
    this.communityHideTimer = setTimeout(() => {
      this.communityHideTimer = undefined;
      if (!this.view.visible) {
        this.communityPanelHidden = true;
        this.disposeCommunityInvitation();
        this.hideCommunityInvitation();
      }
    }, 250);
  }

  private hideCommunityInvitation(): void {
    if (this.communityOfferId) {
      void this.view.webview.postMessage({
        command: 'hideCommunityInvitation', offerId: this.communityOfferId,
      });
    }
  }

  private disposeCommunityInvitation(): void {
    void this.communityInvitation.dispose().catch(error =>
      console.warn('[STM32 Webview] Community invitation could not be released:', error)
    );
  }

  private offerCommunityInvitation(): void {
    if (!this.communityViewReady || !this.view.visible || this.communityBannerWasShown) {
      return;
    }
    void this.communityInvitation.showOnce(offerId => {
      if (!this.view.visible) {
        return Promise.resolve(false);
      }
      this.communityOfferId = offerId;
      return this.view.webview.postMessage({ command: 'showCommunityInvitation', offerId });
    }).then(offered => {
      if (this.debug) {
        console.log('[STM32 Webview] Community invitation offered:', offered);
      }
    }).catch(error => console.warn('[STM32 Webview] Community invitation could not be displayed:', error));
  }

  public showData(
    regions: Region[],
    buildFolder: string,
    configurationKey: string,
    warnings: readonly string[] = []
  ): void {
    if (this.debug) {
      console.log(`[STM32 Webview] Sending ${regions.length} region(s) to webview.`);
    }

    this.view.webview.postMessage({
      command: 'showMapData',
      data: regions,
      currentBuildFolderRelativePath: buildFolder,
      configurationKey,
      columnLayouts: this.columnLayouts[configurationKey] ?? {},
      warnings,
    });
  }

  public showError(message: string): void {
    this.view.webview.postMessage({
      command: 'showAnalysisError',
      message,
    });
  }

  private saveColumnLayout(
    configurationKey: unknown,
    view: unknown,
    widths: unknown
  ): void {
    if (
      typeof configurationKey !== 'string'
      || configurationKey.length === 0
      || configurationKey.length > 4096
      || !isViewMode(view)
    ) {
      return;
    }

    const sanitizedWidths = widths === null ? undefined : sanitizeWidths(widths);
    if (widths !== null && !sanitizedWidths) {
      return;
    }

    const layoutsForConfiguration = {
      ...(this.columnLayouts[configurationKey] ?? {}),
    };
    if (sanitizedWidths) {
      layoutsForConfiguration[view] = sanitizedWidths;
    } else {
      delete layoutsForConfiguration[view];
    }

    if (Object.keys(layoutsForConfiguration).length > 0) {
      this.columnLayouts[configurationKey] = layoutsForConfiguration;
    } else {
      delete this.columnLayouts[configurationKey];
    }

    void this.context.workspaceState.update(
      COLUMN_LAYOUTS_STORAGE_KEY,
      this.columnLayouts
    );
  }

  private async openFile(file: string, line: number, scrollTop?: number) {
    try {
      if (this.debug) {
        console.log(`[STM32 Webview] Attempting to open file: ${file} @ ${line}`);
      }

      const uri = vscode.Uri.file(file);
      const doc = await vscode.workspace.openTextDocument(uri);
      const ed = await vscode.window.showTextDocument(doc, { preserveFocus: true });
      const pos = new vscode.Position(line - 1, 0);
      ed.selection = new vscode.Selection(pos, pos);
      ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);

      // Send message to restore scroll position in webview
      if (scrollTop !== undefined) {
        this.view.webview.postMessage({
          command: 'restoreScroll',
          scrollTop: scrollTop
        });
      }
    } catch (err) {
      vscode.window.showErrorMessage(`Cannot open ${file}`);
      if (this.debug) {
        console.error(`[STM32 Webview] Failed to open file: ${file}`, err);
      }
    }
  }

  private getHtml(): string {
    const webview = this.view.webview;
    const extensionPath = this.context.extensionPath;

    const nonce = createNonce();
    const csp = `default-src 'none'; img-src ${webview.cspSource} blob:; script-src 'nonce-${nonce}' ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline';`;

    const scriptUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(extensionPath, 'dist', 'build-analyzer.bundle.js'))
    );
    const icon1Uri = webview.asWebviewUri(
      vscode.Uri.file(path.join(extensionPath, 'resources', '1.png'))
    );
    const icon2Uri = webview.asWebviewUri(
      vscode.Uri.file(path.join(extensionPath, 'resources', '2.png'))
    );
    const icon3Uri = webview.asWebviewUri(
      vscode.Uri.file(path.join(extensionPath, 'resources', '3.png'))
    );

    let html = fs.readFileSync(
      path.join(extensionPath, 'resources', 'build-analyzer.html'),
      { encoding: 'utf8', flag: 'r' }
    );

    html = html
      .replace(/\$\{csp\}/g, csp)
      .replace(/\$\{nonce\}/g, nonce)
      .replace(/\$\{scriptUri\}/g, scriptUri.toString());

    html = html.replace(
      '<body>',
      `<body data-icon1-uri="${icon1Uri}" data-icon2-uri="${icon2Uri}" data-icon3-uri="${icon3Uri}">`
    );

    return html;
  }
}

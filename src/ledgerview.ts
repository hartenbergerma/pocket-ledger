import { LedgerModifier } from './file-interface';
import type LedgerPlugin from './main';
import { TransactionCache } from './parser';
import { LeaveGuard } from './ui/InlineEditor';
import { LedgerDashboard } from './ui/LedgerDashboard';
import { RAW_VIEW_ACTION_LABEL } from './ui/tutorialSteps';
import { Scope, TextFileView, TFile, ViewState, WorkspaceLeaf } from 'obsidian';
import React from 'react';
import ReactDOM from 'react-dom';

export const LedgerViewType = 'ledger';

export class LedgerView extends TextFileView {
  /** The pencil button in the view's header, which shows the file as text. */
  public readonly textButton: HTMLElement;

  private readonly plugin: LedgerPlugin;
  private txCache: TransactionCache;
  private currentFilePath: string | null;
  private updateInterface: LedgerModifier | null;
  // Set while the dashboard is mounted; it knows about unsaved form changes.
  private leaveGuard: LeaveGuard | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: LedgerPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.txCache = plugin.txCache;

    this.currentFilePath = null;
    this.updateInterface = null;
    this.contentEl.addClass('ledger-corners');

    // Ctrl/Cmd+Enter is also Obsidian's hotkey for opening the link under the
    // cursor, which takes the key before the transaction form sees it. A
    // handler of the view goes first; as it does not return false, the key is
    // passed on to the form, which saves.
    this.scope = new Scope(this.app.scope);
    this.scope.register(['Mod'], 'Enter', () => undefined);

    this.textButton = this.addAction(
      'pencil',
      RAW_VIEW_ACTION_LABEL,
      () => void this.leaveForText(),
    );

    this.redraw();
  }

  public canAcceptExtension(): boolean {
    // Never claim a file for this view based on its extension alone: an
    // extension cannot identify the single configured ledger file, so
    // accepting one here would make Obsidian reuse this view for ANY file
    // sharing that extension — e.g. every Markdown file opened in this leaf
    // while the dashboard is showing. The dashboard is only ever entered
    // through explicit view-state swaps keyed to the configured file's path
    // (the file-open handler and the "Open as Ledger file" menu item in
    // main.ts), which do not consult this method.
    return false;
  }

  /**
   * leaveForText shows the ledger file as text, asking about unsaved form
   * changes first.
   */
  public async leaveForText(): Promise<void> {
    // Before marking the leaf for raw editing, so "Keep editing" leaves no
    // mark behind.
    if (this.hasUnsavedChanges() && !(await this.confirmLeave())) {
      return;
    }
    await this.showFileAsText();
  }

  /**
   * showFileAsText shows the ledger file as text, in source mode, in this
   * view's leaf (the pencil action).
   */
  public async showFileAsText(): Promise<void> {
    const leaf = this.leaf;
    const state = this.getState();
    // Record that this leaf deliberately shows the raw file, or the global
    // setViewState patch (main.ts) would convert it straight back to the
    // dashboard.
    this.plugin.markMarkdownOverride(leaf);
    await leaf.setViewState(
      {
        type: 'markdown',
        // Open in source mode explicitly: switching this Markdown view to
        // reading mode is what brings the dashboard back (see
        // maybeShowDashboardOnReadingMode in main.ts), so a default of
        // reading mode would bounce straight back to the dashboard.
        state: { ...state, mode: 'source' },
        popstate: true,
      } as ViewState,
      { focus: true },
    );
  }

  public getViewType(): string {
    return LedgerViewType;
  }

  public getDisplayText(): string {
    return 'Ledger';
  }

  public getIcon(): string {
    return 'ledger';
  }

  public getViewData(): string {
    return this.data;
  }

  public setViewData(data: string, clear: boolean): void {
    // TODO: Update the txCache and call redraw()

    // TODO: This might not tell me about all file modify events
  }

  public clear(): void {
    // Nothing to clear: the dashboard is drawn from the transaction cache.
  }

  public onload(): void {
    this.plugin.registerTxCacheSubscription(this.handleTxCacheUpdate);
  }

  public onunload(): void {
    this.plugin.deregisterTxCacheSubscription(this.handleTxCacheUpdate);
  }

  public async onClose(): Promise<void> {
    // Unmount the dashboard so its listeners go with it. A tab that is closed
    // drops any unsaved form changes without asking.
    ReactDOM.unmountComponentAtNode(this.contentEl);
    this.leaveGuard = null;
    await super.onClose();
  }

  // Whether an open form has unsaved changes.
  public hasUnsavedChanges(): boolean {
    return this.leaveGuard?.hasUnsavedChanges() ?? false;
  }

  /**
   * confirmLeave is asked before this leaf shows something else (another
   * file, the Markdown editor) while a form has unsaved changes: it asks
   * whether to discard them, and true means go ahead.
   */
  public confirmLeave(): Promise<boolean> {
    return this.leaveGuard?.confirmDiscard() ?? Promise.resolve(true);
  }

  public async onLoadFile(file: TFile): Promise<void> {
    // The dashboard is reserved for the single configured ledger file. Any other
    // file that ends up in this view (for example another file that shares the
    // configured file's extension) is handed back to the Markdown editor so it
    // behaves like a normal text file.
    if (file.path !== this.plugin.settings.ledgerFile) {
      // Tear down the dashboard immediately so it does not linger, then swap to
      // the Markdown view. The swap is deferred because setViewState cannot run
      // while Obsidian is still loading this file into the view.
      this.currentFilePath = null;
      ReactDOM.unmountComponentAtNode(this.contentEl);
      this.contentEl.empty();
      const leaf = this.leaf;
      window.setTimeout(() => {
        void leaf.setViewState({
          type: 'markdown',
          state: { file: file.path },
          popstate: true,
        } as ViewState);
      }, 0);
      return;
    }

    this.txCache = this.plugin.txCache;

    if (this.currentFilePath !== file.path) {
      this.currentFilePath = file.path;
      this.updateInterface = new LedgerModifier(this.plugin, file);
      this.redraw();
    }
  }

  public async onUnloadFile(file: TFile): Promise<void> {
    // TODO: Use this to persist any changes that need to be saved.
    // TODO: Tear down the file watch if this is a non-default file.
  }

  public readonly redraw = (): void => {
    const contentEl = this.containerEl.children[1];

    if (this.currentFilePath && this.updateInterface) {
      ReactDOM.render(
        React.createElement(LedgerDashboard, {
          settings: this.plugin.settings,
          txCache: this.txCache,
          updater: this.updateInterface,
          registerLeaveGuard: this.setLeaveGuard,
          onStartOwnLedger: () => void this.startOwnLedger(),
          onEditAsText: () => void this.showFileAsText(),
          onOpenSettings: () => this.plugin.openSettings(),
        }),
        this.contentEl,
      );
      // The first time the dashboard is shown, it introduces itself.
      this.plugin.tutorial.maybeStart(this.leaf);
    } else {
      contentEl.empty();
      const span = contentEl.createSpan();
      span.setText('Loading...');
    }
  };

  // The example's banner button: unsaved form changes go first, as the file
  // is about to be replaced.
  private readonly startOwnLedger = async (): Promise<void> => {
    if (this.hasUnsavedChanges() && !(await this.confirmLeave())) {
      return;
    }
    this.plugin.tutorial.openStartDialog(this.leaf);
  };

  private readonly setLeaveGuard = (guard: LeaveGuard | null): void => {
    this.leaveGuard = guard;
  };

  private readonly handleTxCacheUpdate = (txCache: TransactionCache): void => {
    this.txCache = txCache;

    // The plugin only monitors the ledger file for changes, so we will only be
    // notified for that file. If we are viewing a different file currently then
    // we should not redraw for this event.
    if (this.currentFilePath === this.plugin.settings.ledgerFile) {
      this.redraw();
    }
  };

  // TODO: Create a save function that can be passed into the React app to save
  // data back to the file.  Look into what the existing save function on this
  // class does and whether that can be leveraged (maybe it calls getViewData).
}

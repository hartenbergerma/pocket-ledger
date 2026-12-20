import { uniquePath } from './attachment-utils';
import {
  exampleLedger,
  isBlankLedger,
  isExampleLedger,
} from './example-ledger';
import { accountPrefixes } from './form-utils';
import { LedgerView, LedgerViewType } from './ledgerview';
import type LedgerPlugin from './main';
import { StartOwnLedgerModal } from './modals';
import { untypedAccounts } from './transaction-utils';
import { Tour, TourStep } from './ui/Tour';
import {
  initialBalancesStep,
  ledgerReadyStep,
  pasteSteps,
  tutorialSteps,
} from './ui/tutorialSteps';
import { MarkdownView, Notice, Platform, TFile, WorkspaceLeaf } from 'obsidian';
import React from 'react';
import ReactDOM from 'react-dom';

/** tutorialIndex once part 1 (the dashboard tour) was finished or closed. */
export const TUTORIAL_DONE = -1;

/** How long the dashboard gets to draw before a tour starts, in ms. */
const START_DELAY = 400;

/** How often a tour about to start checks whether a window has closed, in ms. */
const WINDOW_CHECK = 500;

/** The two ways to start one's own ledger from the example. */
export type OwnLedgerStart = 'scratch' | 'paste';

/**
 * Tutorial runs the tutorial's tours and cards. It belongs to the plugin
 * rather than to the dashboard: a tour goes on while the add form is open and
 * while the ledger file is shown as text, and the dashboard redrawing (e.g.
 * after saving a transaction) must not restart it.
 *
 * Part 1 is the dashboard tour (see ui/tutorialSteps.tsx), shown the first
 * time the dashboard opens, on the example ledger if the file is blank. On the
 * example it ends at "Start your own ledger", which empties the file: the user
 * then starts from scratch or pastes a ledger they already have. Part 2 comes
 * with the initial balances, the first transaction of an empty ledger, every
 * time, whether part 1 was done or not: a card explains the form, and a last
 * card follows once they are saved.
 */
export class Tutorial {
  private readonly plugin: LedgerPlugin;
  private root: HTMLElement | null = null;
  // The leaf a tour follows (part 1, pasting); null for a card on its own.
  private leaf: WorkspaceLeaf | null = null;
  // A part 1 tour about to start: its timer, in the leaf's window.
  private pending: number | null = null;
  private pendingWin: Window | null = null;
  // Set while a blank ledger file is being filled with the example.
  private preparing = false;
  // The tour was asked for (the command) while accounts had no type: it
  // starts once they all have one.
  private requested = false;

  constructor(plugin: LedgerPlugin) {
    this.plugin = plugin;
    plugin.registerEvent(
      plugin.app.workspace.on('layout-change', this.stopIfLeafGone),
    );
    plugin.register(() => this.stop());
  }

  public get running(): boolean {
    return this.root !== null;
  }

  /**
   * maybeStart starts part 1 in `leaf` the first time the dashboard is shown,
   * until the user has finished or closed it once, or when it was asked for
   * while accounts had no type. While accounts have no type the dashboard
   * shows only what to do about them, so the tour waits.
   */
  public maybeStart(leaf: WorkspaceLeaf): void {
    if (
      this.running ||
      this.pending !== null ||
      this.preparing ||
      this.hasUntypedAccounts() ||
      (!this.requested && this.plugin.settings.tutorialIndex === TUTORIAL_DONE)
    ) {
      return;
    }
    this.startSoon(leaf);
  }

  /**
   * startSoon starts part 1 in `leaf` once the dashboard has drawn, and not
   * behind a window such as the settings. A blank ledger file is filled with
   * the example first, for the tour to show. While accounts have no type, it
   * starts later instead (see maybeStart).
   */
  public startSoon(leaf: WorkspaceLeaf): void {
    if (this.hasUntypedAccounts()) {
      this.requested = true;
      return;
    }
    const win = leaf.view.containerEl.win;
    this.cancelPending();
    this.preparing = true;
    this.prepareLedger()
      .then((isExample) => {
        this.preparing = false;
        const attempt = (): void => {
          this.pending = null;
          this.pendingWin = null;
          if (win.document.body.querySelector('.modal-container')) {
            this.pendingWin = win;
            this.pending = win.setTimeout(attempt, WINDOW_CHECK);
            return;
          }
          // Only in a dashboard the user can see (not a background tab) that
          // shows the dashboard itself.
          if (
            leaf.view.getViewType() === LedgerViewType &&
            leaf.view.containerEl.isShown() &&
            !this.hasUntypedAccounts()
          ) {
            this.requested = false;
            this.start(leaf, isExample);
          }
        };
        this.pendingWin = win;
        this.pending = win.setTimeout(attempt, START_DELAY);
      })
      .catch((e) => {
        this.preparing = false;
        console.error('ledger: could not start the tutorial', e);
      });
  }

  public stop(): void {
    if (this.root) {
      ReactDOM.unmountComponentAtNode(this.root);
      this.root.remove();
    }
    this.root = null;
    this.leaf = null;
  }

  /**
   * openStartDialog asks how the user wants to start their own ledger (the
   * example's banner button), then replaces the example.
   */
  public openStartDialog(leaf: WorkspaceLeaf): void {
    new StartOwnLedgerModal(this.plugin.app, (choice) => {
      this.startOwnLedger(choice, leaf).catch((e) => {
        console.error('ledger: could not replace the example ledger', e);
        new Notice('Could not replace the example ledger.');
      });
    }).open();
  }

  /**
   * explainInitialBalances shows the card that explains the initial balances
   * form `form`, unless a tour is going on. onClose runs once the card is
   * closed. Returns whether the card is shown.
   */
  public explainInitialBalances(
    form: HTMLElement,
    onClose: () => void,
  ): boolean {
    if (this.running) {
      return false;
    }
    this.run(
      [initialBalancesStep(form, Platform.isMobile)],
      form.ownerDocument,
      null,
      () => {
        this.stop();
        onClose();
      },
    );
    return true;
  }

  /**
   * initialBalancesSaved shows the last card of part 2 once the initial
   * balances are saved: it points at the ledger button. A tour going on
   * (part 1, which may open the form) is left alone.
   */
  public initialBalancesSaved(): void {
    if (this.leaf !== null) {
      return;
    }
    this.stop();
    // Once the dashboard shows the new transaction.
    window.setTimeout(() => {
      if (this.running) {
        return;
      }
      const doc = activeDocument;
      this.run([ledgerReadyStep(doc, Platform.isMobile)], doc, null, () =>
        this.stop(),
      );
    }, START_DELAY);
  }

  private hasUntypedAccounts(): boolean {
    const txCache = this.plugin.txCache;
    return !!txCache && untypedAccounts(txCache).length > 0;
  }

  private cancelPending(): void {
    if (this.pending !== null) {
      this.pendingWin?.clearTimeout(this.pending);
    }
    this.pending = null;
    this.pendingWin = null;
  }

  private ledgerTFile(): TFile | null {
    const file = this.plugin.app.vault.getAbstractFileByPath(
      this.plugin.settings.ledgerFile,
    );
    return file instanceof TFile ? file : null;
  }

  /**
   * prepareLedger fills a blank ledger file with the example and tells
   * whether the file is the example.
   */
  private async prepareLedger(): Promise<boolean> {
    const file = this.ledgerTFile();
    if (!file) {
      return false;
    }
    const vault = this.plugin.app.vault;
    const contents = await vault.read(file);
    if (isBlankLedger(contents)) {
      await vault.modify(
        file,
        exampleLedger(this.plugin.settings, window.moment()),
      );
      return true;
    }
    return isExampleLedger(contents);
  }

  private run(
    steps: TourStep[],
    doc: Document,
    leaf: WorkspaceLeaf | null,
    onEnd: (completed: boolean) => void,
    tour = false,
  ): void {
    this.stop();
    this.leaf = leaf;
    this.root = doc.body.createDiv({ cls: 'ledger-tour' });
    ReactDOM.render(
      React.createElement(Tour, {
        steps,
        doc,
        onEnd,
        // Cards outside the dashboard tour stand on their own.
        progress: tour,
        skippable: tour,
      }),
      this.root,
    );
  }

  private start(leaf: WorkspaceLeaf, isExample: boolean): void {
    const settings = this.plugin.settings;
    const ledgerFile = settings.ledgerFile;
    const steps = tutorialSteps({
      leaf,
      ledgerFile,
      mobile: Platform.isMobile,
      isDashboard: () => leaf.view.getViewType() === LedgerViewType,
      isRawLedger: () =>
        leaf.view instanceof MarkdownView &&
        leaf.view.file?.path === ledgerFile,
      isExample,
      prefixes: accountPrefixes(settings),
      currencySymbol: settings.currencySymbol,
      hasAccount: (account) => {
        const name = account.toLocaleLowerCase();
        return (this.plugin.txCache?.accounts ?? []).some(
          (a) => a.toLocaleLowerCase() === name,
        );
      },
    });
    this.run(steps, leaf.view.containerEl.doc, leaf, this.endPartOne, true);
  }

  // Finished or closed: part 1 does not come back on its own.
  private readonly endPartOne = (): void => {
    this.stop();
    this.plugin.settings.tutorialIndex = TUTORIAL_DONE;
    void this.plugin.saveData(this.plugin.settings);
  };

  /**
   * startOwnLedger replaces the example: a copy goes to the trash (following
   * the "Deleted files" setting), the file is emptied and part 1 counts as
   * done. To paste a ledger, the file then opens as text.
   */
  private async startOwnLedger(
    choice: OwnLedgerStart,
    leaf: WorkspaceLeaf,
  ): Promise<void> {
    const file = this.ledgerTFile();
    if (!file) {
      return;
    }
    this.stop();
    this.cancelPending();
    // First, or the dashboard redrawing for the emptied file would fill it
    // with the example again (part 1 not done, file blank).
    const settings = this.plugin.settings;
    settings.tutorialIndex = TUTORIAL_DONE;
    await this.plugin.saveData(settings);

    const { vault, fileManager } = this.plugin.app;
    const copyPath = uniquePath(
      file.parent?.path ?? '',
      `${file.basename} (example).${file.extension}`,
      (path) => vault.getAbstractFileByPath(path) !== null,
    );
    const copy = await vault.copy(file, copyPath);
    await fileManager.trashFile(copy);
    await vault.modify(file, '');
    new Notice('The example ledger was moved to the trash.');

    if (choice === 'paste' && leaf.view instanceof LedgerView) {
      await leaf.view.showFileAsText();
      this.startPaste(leaf);
    }
  }

  /** startPaste guides pasting a ledger into the file shown as text. */
  private startPaste(leaf: WorkspaceLeaf): void {
    const ledgerFile = this.plugin.settings.ledgerFile;
    const isRawLedger = (): boolean =>
      leaf.view instanceof MarkdownView && leaf.view.file?.path === ledgerFile;
    const steps = pasteSteps({
      leaf,
      mobile: Platform.isMobile,
      isDashboard: () => leaf.view.getViewType() === LedgerViewType,
      isRawLedger,
      hasText: () =>
        leaf.view instanceof MarkdownView &&
        leaf.view.editor.getValue().trim() !== '',
    });
    window.setTimeout(() => {
      this.run(steps, leaf.view.containerEl.doc, leaf, () => this.stop());
    }, START_DELAY);
  }

  // The tour's leaf was closed, or shows something other than the ledger:
  // drop the tour. Part 1 starts again the next time the dashboard opens.
  private readonly stopIfLeafGone = (): void => {
    const leaf = this.leaf;
    if (!leaf) {
      return;
    }
    const view = leaf.view;
    const stillLedger =
      view.getViewType() === LedgerViewType ||
      (view instanceof MarkdownView &&
        view.file?.path === this.plugin.settings.ledgerFile);
    if (!view.containerEl.isConnected || !stillLedger) {
      this.stop();
    }
  };
}

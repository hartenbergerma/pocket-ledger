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
import { openObsidianSettings } from './obsidian-settings';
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

/** Where the id of the step part 1 is at is kept, per vault and device. */
const STEP_KEY = 'pocket-ledger-tutorial-step';

/** How long a step taken up again may take to bring back what it needs, in ms. */
const RESTORE_TIMEOUT = 2000;
const RESTORE_CHECK = 100;

/** The two ways to start one's own ledger from the example. */
export type OwnLedgerStart = 'scratch' | 'paste';

/**
 * Tutorial runs the tutorial's tours and cards. It belongs to the plugin
 * rather than to the dashboard: a tour goes on while the add form is open and
 * while the ledger file is shown as text, and the dashboard redrawing (e.g.
 * after saving a transaction) must not restart it.
 *
 * When the user leaves the ledger or closes Obsidian during part 1, it goes on
 * at the same step the next time the dashboard shows. The step is kept on the
 * device rather than in the settings, which may be synced: a phone and a tablet
 * can each be at a step of their own.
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
  // Whether that tour is part 1, which can be taken up again.
  private partOne = false;
  // A part 1 tour about to start: its timer, in the leaf's window.
  private pending: number | null = null;
  private pendingWin: Window | null = null;
  // Set while a blank ledger file is being filled with the example.
  private preparing = false;
  // The tour was asked for (the command) while accounts had no type: it
  // starts once they all have one.
  private requested = false;
  // Counts the attempts to start part 1: only the latest goes through.
  private attempts = 0;

  constructor(plugin: LedgerPlugin) {
    this.plugin = plugin;
    plugin.registerEvent(
      plugin.app.workspace.on('layout-change', this.onLeavesChange),
    );
    plugin.registerEvent(
      plugin.app.workspace.on('active-leaf-change', this.onLeavesChange),
    );
    plugin.register(() => this.stop());
  }

  public get running(): boolean {
    return this.root !== null;
  }

  /**
   * maybeStart starts part 1 in `leaf` the first time the dashboard is shown,
   * until the user has finished or closed it once, when it was left halfway,
   * or when it was asked for while accounts had no type. While accounts have no
   * type the dashboard shows only what to do about them, so the tour waits.
   */
  public maybeStart(leaf: WorkspaceLeaf): void {
    if (
      this.running ||
      this.pending !== null ||
      this.preparing ||
      this.hasUntypedAccounts() ||
      (!this.requested &&
        this.savedStep() === null &&
        this.plugin.settings.tutorialIndex === TUTORIAL_DONE)
    ) {
      return;
    }
    this.startSoon(leaf);
  }

  /**
   * startSoon starts part 1 in `leaf` once the dashboard has drawn, and not
   * behind a window such as the settings. A blank ledger file is filled with
   * the example first, for the tour to show. While accounts have no type, it
   * starts later instead (see maybeStart). It goes on at the step it was left
   * at, if any (see reset).
   */
  public startSoon(leaf: WorkspaceLeaf): void {
    if (this.hasUntypedAccounts()) {
      this.requested = true;
      return;
    }
    const win = leaf.view.containerEl.win;
    this.cancelPending();
    this.preparing = true;
    const current = ++this.attempts;
    this.prepareLedger()
      .then((isExample) => {
        if (current !== this.attempts) {
          return;
        }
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
            this.start(leaf, isExample, win);
          }
        };
        this.pendingWin = win;
        this.pending = win.setTimeout(attempt, START_DELAY);
      })
      .catch((e) => {
        if (current === this.attempts) {
          this.preparing = false;
        }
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

  /** reset ends a tour going on, and lets part 1 start from the beginning. */
  public reset(): void {
    this.attempts++;
    this.preparing = false;
    this.cancelPending();
    this.stop();
    this.saveStep(null);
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
      this.run(
        [
          ledgerReadyStep(
            doc,
            Platform.isMobile,
            () => this.plugin.sidebarButtons.add,
          ),
        ],
        doc,
        null,
        () => this.stop(),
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
    tour?: { startAt: number; onStep: (id: string) => void },
  ): void {
    this.stop();
    this.leaf = leaf;
    this.partOne = !!tour;
    this.root = doc.body.createDiv({ cls: 'ledger-tour ledger-corners' });
    ReactDOM.render(
      React.createElement(Tour, {
        steps,
        doc,
        onEnd,
        // Cards outside the dashboard tour stand on their own.
        progress: !!tour,
        skippable: !!tour,
        startAt: tour?.startAt,
        onStep: tour?.onStep,
        header: () => this.viewHeader(leaf),
      }),
      this.root,
    );
  }

  /**
   * viewHeader finds the header above the dashboard (or the view in use),
   * which cards keep clear of. It is not part of Obsidian's API: without it,
   * they leave room for one.
   */
  private viewHeader(leaf: WorkspaceLeaf | null): Element | null {
    const view = (leaf ?? this.plugin.app.workspace.getMostRecentLeaf())?.view;
    return view?.containerEl.querySelector('.view-header') ?? null;
  }

  private savedStep(): string | null {
    const id: unknown = this.plugin.app.loadLocalStorage(STEP_KEY);
    return typeof id === 'string' ? id : null;
  }

  private saveStep(id: string | null): void {
    this.plugin.app.saveLocalStorage(STEP_KEY, id);
  }

  private start(leaf: WorkspaceLeaf, isExample: boolean, win: Window): void {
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
      textButton: () =>
        leaf.view instanceof LedgerView ? leaf.view.textButton : null,
      ribbonButtons: () => [
        this.plugin.sidebarButtons.add,
        this.plugin.sidebarButtons.dashboard,
      ],
      showAsText: () => {
        if (leaf.view instanceof LedgerView) {
          void leaf.view.leaveForText();
        }
      },
      showDashboard: () => this.plugin.showDashboard(leaf),
      openObsidianSettings: (tab, page) => {
        openObsidianSettings(this.plugin.app, tab, page);
      },
    });
    const run = (startAt: number): void => {
      this.run(steps, leaf.view.containerEl.doc, leaf, this.endPartOne, {
        startAt,
        // While the user leaves, steps may pass that no longer apply.
        onStep: (id) => {
          if (this.showsLedger(leaf) && leaf.view.containerEl.isShown()) {
            this.saveStep(id);
          }
        },
      });
    };

    const saved = steps.findIndex((s) => s.id === this.savedStep());
    const restore = saved > 0 ? steps[saved].restore : undefined;
    if (!restore) {
      run(resumeIndex(steps, saved));
      return;
    }
    // Bring back what the step needs (the form) before showing it.
    const deadline = Date.now() + RESTORE_TIMEOUT;
    const attempt = (): void => {
      this.pending = null;
      this.pendingWin = null;
      if (!this.showsLedger(leaf) || !leaf.view.containerEl.isShown()) {
        return;
      }
      if (restore()) {
        run(saved);
      } else if (Date.now() >= deadline) {
        run(resumeIndex(steps, saved));
      } else {
        this.pendingWin = win;
        this.pending = win.setTimeout(attempt, RESTORE_CHECK);
      }
    };
    attempt();
  }

  // Finished or closed: part 1 does not come back on its own.
  private readonly endPartOne = (): void => {
    this.stop();
    this.saveStep(null);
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
    this.reset();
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
      isDashboard: () => leaf.view.getViewType() === LedgerViewType,
      isRawLedger,
      hasText: () =>
        leaf.view instanceof MarkdownView &&
        leaf.view.editor.getValue().trim() !== '',
      showDashboard: () => this.plugin.showDashboard(leaf),
    });
    window.setTimeout(() => {
      this.run(steps, leaf.view.containerEl.doc, leaf, () => this.stop());
    }, START_DELAY);
  }

  /** Whether `leaf` shows the ledger, as the dashboard or as text. */
  private showsLedger(leaf: WorkspaceLeaf): boolean {
    const view = leaf.view;
    return (
      view.containerEl.isConnected &&
      (view.getViewType() === LedgerViewType ||
        (view instanceof MarkdownView &&
          view.file?.path === this.plugin.settings.ledgerFile))
    );
  }

  // The tour's leaf was closed, or shows something other than the ledger: drop
  // the tour. Part 1 also goes while its tab is in the background, and goes on
  // as soon as a dashboard shows again.
  private readonly onLeavesChange = (): void => {
    const leaf = this.leaf;
    if (leaf) {
      if (
        !this.showsLedger(leaf) ||
        (this.partOne && !leaf.view.containerEl.isShown())
      ) {
        this.stop();
      }
      return;
    }
    const dashboard = this.plugin.app.workspace
      .getLeavesOfType(LedgerViewType)
      .find((l) => l.view.containerEl.isShown());
    if (dashboard) {
      this.maybeStart(dashboard);
    }
  };
}

/**
 * resumeIndex is where a tour left at step `saved` goes on when that step
 * cannot be shown: at the last one before it that applies as things are. A step
 * that needs something brought back first (see TourStep.restore) does not.
 */
export const resumeIndex = (steps: TourStep[], saved: number): number => {
  for (let i = saved; i > 0; i--) {
    const step = steps[i];
    if (!step.restore && (!step.applies || step.applies())) {
      return i;
    }
  }
  return 0;
};

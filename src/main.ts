import {
  renamedPath,
  renameLinks,
  resolveAttachmentFolder,
} from './attachment-utils';
import { getTransactionCache, LedgerModifier } from './file-interface';
import { billIcon } from './graphics';
import { LedgerView, LedgerViewType } from './ledgerview';
import type { TransactionCache } from './parser';
import { ISettings, settingsWithDefaults } from './settings';
import { SettingsTab } from './settings-tab';
import { Tutorial } from './tutorial';
import {
  ADD_RIBBON_LABEL,
  DASHBOARD_RIBBON_LABEL,
} from './ui/tutorialSteps';
import type { default as MomentType } from 'moment';
import { around } from 'monkey-around';
import {
  addIcon,
  MarkdownView,
  Menu,
  Notice,
  ObsidianProtocolData,
  Plugin,
  TAbstractFile,
  TFile,
  ViewState,
  WorkspaceLeaf,
} from 'obsidian';

declare global {
  interface Window {
    moment: typeof MomentType;
  }
}

/**
 * leafIdOf returns the workspace leaf's internal id, used to remember per-leaf
 * state (which leaf is deliberately showing the ledger file as raw Markdown).
 */
const leafIdOf = (leaf: WorkspaceLeaf): string =>
  (leaf as unknown as { id?: string }).id ?? '';

export default class LedgerPlugin extends Plugin {
  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  public settings: ISettings;

  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  public txCache: TransactionCache;

  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  public tutorial: Tutorial;

  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  private txCacheSubscriptions: ((txCache: TransactionCache) => void)[];

  // Leaves (by id) in which the user deliberately opened the ledger file as
  // raw Markdown via the dashboard's pencil action. The setViewState patch
  // below leaves these alone; everywhere else the ledger file always opens as
  // the dashboard.
  private readonly markdownOverrides = new Set<string>();

  private renameQueue: Promise<void> = Promise.resolve();

  public async onload(): Promise<void> {
    this.txCacheSubscriptions = [];

    await this.loadSettings();
    this.addSettingTab(new SettingsTab(this));
    this.tutorial = new Tutorial(this);

    addIcon('ledger', billIcon);
    this.addRibbonIcon('ledger', ADD_RIBBON_LABEL, async () => {
      const ledgerFile = await this.createLedgerFileIfMissing();
      new LedgerModifier(this, ledgerFile).openExpenseModal('new');
    });
    this.addRibbonIcon('trending-up', DASHBOARD_RIBBON_LABEL, () => {
      void this.openLedgerDashboard();
    });

    this.registerObsidianProtocolHandler('ledger', this.handleProtocolAction);

    this.registerView(LedgerViewType, (leaf) => new LedgerView(leaf, this));

    // Open .ledger files as plain text (Markdown editor) by default so they
    // are viewable at all. The dashboard is reserved for the single configured
    // ledger file, which the setViewState patch below routes into the Ledger
    // view; files that merely share the extension are left as text.
    // Another plugin may already have claimed the extension; the ledger file
    // still opens as the dashboard then, through the setViewState patch.
    try {
      this.registerExtensions(['ledger'], 'markdown');
    } catch (e) {
      console.error('ledger: could not register the .ledger extension', e);
    }

    this.registerEvent(
      this.app.vault.on('modify', (file: TAbstractFile) => {
        if (file.path === this.settings.ledgerFile) {
          void this.updateTransactionCache();
        }
      }),
    );

    // When the ledger file (or a folder containing it) is renamed or moved,
    // follow it so the setting keeps pointing at it. Obsidian also only
    // updates links in the notes it indexes, not in the ledger file, so keep
    // transaction attachment links pointing at renamed or moved files (and
    // folders) here.
    this.registerEvent(
      this.app.vault.on('rename', (file: TAbstractFile, oldPath: string) => {
        const ledgerPath = renamedPath(
          this.settings.ledgerFile,
          oldPath,
          file.path,
        );
        if (ledgerPath !== undefined) {
          // Updated right away so views and handlers comparing paths keep
          // recognising the ledger file; persisted in the queue below.
          this.settings.ledgerFile = ledgerPath;
        }
        // Renaming a folder fires an event per file; run them one at a time
        // so each sees the previous one's changes.
        this.renameQueue = this.renameQueue
          .then(async () => {
            if (ledgerPath !== undefined) {
              await this.saveSettings();
            }
            await this.updateLinksAfterRename(file.path, oldPath);
          })
          .catch((e) => console.error('ledger: handling a rename failed', e));
      }),
    );

    // Editing the ledger file happens in the Markdown view's source mode.
    // Switching that view to reading mode signals the user is done editing, so
    // bring the dashboard back. Mode toggles do not fire file-open, but they do
    // change the layout.
    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.maybeShowDashboardOnReadingMode();
      }),
    );

    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the patched methods below get the leaf as `this`, so the plugin needs another name
    const self = this;

    // The configured ledger file (and only that file, regardless of extension)
    // always opens as the dashboard. Every way a file lands in a leaf — a
    // click in the explorer, the quick switcher, a leaf being reused from
    // another (possibly editing) file, or a view restored with the workspace —
    // funnels through WorkspaceLeaf.setViewState with a markdown view state,
    // so the type is rewritten to the Ledger view right there. Reacting to
    // file-open events instead proved unreliable when a Markdown view was
    // reused from another file. The only exception is a leaf in which the user
    // explicitly chose raw editing via the dashboard's pencil action (tracked
    // in markdownOverrides until the leaf shows a different file, returns to
    // the dashboard, or is closed).
    // Whether this view state replaces the dashboard in `view`'s leaf. The
    // ledger file in a Markdown state becomes the dashboard again (see below)
    // unless the user chose raw editing; any other file or view is a switch.
    const leavesDashboard = (view: LedgerView, state: ViewState): boolean => {
      const file = state.state?.file as string | undefined;
      const current = view.file?.path;
      if (state.type === LedgerViewType) {
        return file !== undefined && file !== current;
      }
      if (state.type === 'markdown' && file === self.settings.ledgerFile) {
        return (
          self.markdownOverrides.has(leafIdOf(view.leaf)) || file !== current
        );
      }
      return true;
    };

    this.register(
      around(WorkspaceLeaf.prototype, {
        setViewState(next) {
          return function (
            this: WorkspaceLeaf,
            state: ViewState,
            eState?: unknown,
          ): Promise<void> {
            // Showing something else in a dashboard whose form has unsaved
            // changes asks first, and does nothing if the user keeps editing.
            const view = this.view;
            if (
              view instanceof LedgerView &&
              view.hasUnsavedChanges() &&
              leavesDashboard(view, state)
            ) {
              return view.confirmLeave().then((leave) => {
                if (leave) {
                  return this.setViewState(state, eState);
                }
              });
            }
            if (state.type === 'markdown' && state.state?.file) {
              if (state.state.file === self.settings.ledgerFile) {
                if (!self.markdownOverrides.has(leafIdOf(this))) {
                  return next.call(
                    this,
                    { ...state, type: LedgerViewType },
                    eState,
                  );
                }
              } else {
                // The leaf moved on to a different file; a raw-editing
                // override no longer applies to it.
                self.markdownOverrides.delete(leafIdOf(this));
              }
            }
            return next.call(this, state, eState);
          };
        },
        detach(next) {
          return function (this: WorkspaceLeaf) {
            self.markdownOverrides.delete(leafIdOf(this));
            return next.call(this);
          };
        },
      }),
    );
    // onMoreOptionsMenu is not in the API typings, but Obsidian (1.15) still
    // calls it when it builds a Markdown view's "More options" menu.
    const markdownViewProto = MarkdownView.prototype as MarkdownView & {
      onMoreOptionsMenu(menu: Menu): void;
    };
    this.register(
      around(markdownViewProto, {
        onMoreOptionsMenu(next) {
          return function (this: MarkdownView, menu: Menu) {
            const file = this.file;
            if (file && file.path === self.settings.ledgerFile) {
              menu
                .addItem((item) => {
                  item
                    .setTitle('Open as Ledger file')
                    .setIcon('ledger')
                    .onClick(() => {
                      void this.leaf.setViewState({
                        type: LedgerViewType,
                        state: { file: file.path },
                        popstate: true,
                      } as ViewState);
                    });
                })
                .addSeparator();
            }
            next.call(this, menu);
          };
        },
      }),
    );

    this.addCommand({
      id: 'add-transaction',
      name: 'Add transaction',
      icon: 'ledger',
      callback: async () => {
        const ledgerFile = await this.createLedgerFileIfMissing();
        new LedgerModifier(this, ledgerFile).openExpenseModal('new');
      },
    });

    this.addCommand({
      id: 'open-dashboard',
      name: 'Open dashboard',
      icon: 'ledger',
      callback: () => {
        void this.openLedgerDashboard();
      },
    });

    // The id is the old "Reset tutorial" command's, so hotkeys keep working.
    this.addCommand({
      id: 'reset-tutorial',
      name: 'Start tutorial',
      icon: 'ledger',
      callback: async () => {
        const leaf = await this.openLedgerDashboard();
        this.tutorial.startSoon(leaf);
      },
    });

    this.app.workspace.onLayoutReady(() => {
      void this.updateTransactionCache();
      // The ledger file opens as the dashboard by default. A restored session
      // can bring it back as raw Markdown instead (e.g. it was left in edit
      // mode when Obsidian closed), and no file-open event fires for views
      // restored with the workspace — so swap the restored view here.
      this.maybeShowDashboard(this.app.workspace.getActiveFile());
    });
  }

  /**
   * markMarkdownOverride records that the user deliberately switched the
   * provided leaf to the raw Markdown editor (via the dashboard's pencil
   * action), so the global setViewState patch must not convert it back to the
   * dashboard. The override lasts until the leaf shows a different file,
   * returns to the dashboard, or is closed.
   */
  public readonly markMarkdownOverride = (leaf: WorkspaceLeaf): void => {
    this.markdownOverrides.add(leafIdOf(leaf));
  };

  /**
   * refreshLedgerFile is called when the configured ledger file path changes
   * (e.g. from the settings tab). It reparses the new file.
   */
  public readonly refreshLedgerFile = (): void => {
    this.updateTransactionCache().catch((e) =>
      console.error('ledger: failed to update the transaction cache', e),
    );
  };

  /**
   * saveSettings persists the settings and force-updates every open ledger
   * view. The ledger file is reparsed rather than the views merely redrawn,
   * because some settings (e.g. the account prefixes) change how it is read;
   * the new transaction cache then redraws each subscribed dashboard.
   */
  public readonly saveSettings = async (): Promise<void> => {
    await this.saveData(this.settings);
    this.refreshLedgerFile();
  };

  /**
   * registerTxCacheSubscriptions takes a function which will be called any time
   * the transaction cache is updated. The cache will automatically be updated
   * whenever the ledger file is modified.
   */
  public registerTxCacheSubscription = (
    fn: (txCache: TransactionCache) => void,
  ): void => {
    this.txCacheSubscriptions.push(fn);
  };

  /**
   * deregisterTxCacheSubscription removes a function which was added using
   * registerTxCacheSubscription.
   */
  public deregisterTxCacheSubscription = (
    fn: (txCache: TransactionCache) => void,
  ): void => {
    this.txCacheSubscriptions.remove(fn);
  };

  /**
   * attachmentFolder returns the vault folder files attached to transactions
   * are saved to. With `ignoreSetting` it returns the default used when the
   * setting is empty: Obsidian's attachment folder + "/ledger".
   */
  public readonly attachmentFolder = (ignoreSetting = false): string => {
    // attachmentFolderPath is not part of the public API typings.
    const vault = this.app.vault as unknown as {
      getConfig?: (key: string) => unknown;
    };
    const obsidianPath = vault.getConfig?.('attachmentFolderPath');
    return resolveAttachmentFolder(
      ignoreSetting ? '' : this.settings.attachmentFolder,
      typeof obsidianPath === 'string' ? obsidianPath : undefined,
      this.settings.ledgerFile,
    );
  };

  public readonly createLedgerFileIfMissing = async (): Promise<TFile> => {
    const existing = this.app.vault.getAbstractFileByPath(
      this.settings.ledgerFile,
    );
    if (existing instanceof TFile) {
      return existing;
    }
    const created = await this.app.vault.create(
      this.settings.ledgerFile,
      this.generateLedgerFileExampleContent(),
    );
    await this.updateTransactionCache();
    return created;
  };

  /**
   * updateLinksAfterRename rewrites links in the ledger file that pointed at
   * `oldPath` (a file, or a folder containing linked files) to `newPath`.
   */
  private readonly updateLinksAfterRename = async (
    newPath: string,
    oldPath: string,
  ): Promise<void> => {
    const ledger = this.app.vault.getAbstractFileByPath(
      this.settings.ledgerFile,
    );
    if (!(ledger instanceof TFile) || ledger.path === newPath) {
      return;
    }
    const before = await this.app.vault.read(ledger);
    const { contents, count } = renameLinks(before, oldPath, newPath);
    if (count === 0) {
      return;
    }
    await this.app.vault.modify(ledger, contents);
    new Notice(
      `Updated ${count} attachment link${count === 1 ? '' : 's'} in the ledger`,
    );
  };

  private async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<ISettings> | null;
    this.settings = settingsWithDefaults(saved ?? {});
    void this.saveData(this.settings);
  }

  private readonly openLedgerDashboard = async (): Promise<WorkspaceLeaf> => {
    const ledgerTFile = await this.createLedgerFileIfMissing();
    // An existing leaf that may navigate (not pinned), or a new one.
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(ledgerTFile);
    return leaf;
  };

  private readonly generateLedgerFileExampleContent = (): string =>
    `alias a=${this.settings.assetAccountsPrefix}
alias b=${this.settings.assetAccountsPrefix}:Banking
alias c=${this.settings.liabilityAccountsPrefix}:Credit
alias l=${this.settings.liabilityAccountsPrefix}
alias e=${this.settings.expenseAccountsPrefix}
alias i=${this.settings.incomeAccountsPrefix}

; Lines starting with a semicolon are comments and will not be parsed.

; This is an example of what a transaction looks like.
; Every transaction must balance to 0 if you add up all the lines.
; If the last line is left empty, it will automatically balance the transaction.
; 
; 2021-12-25 Starbucks Coffee
;     e:Food:Treats     $5.25   ; To this account
;     c:Chase                           ; From this account

; Use this transaction to fill in the balances from your bank accounts.
; This only needs to be done once, and enables you to reconcile your
; Ledger file with your bank account statements.

${window.moment().format('YYYY-MM-DD')} Starting Balances
    ; Add a line for each bank account or credit card
    c:Chase                   $-250.45
    b:BankOfAmerica    $450.27
    Equity:Opening Balances      ; Leave this line alone

; I highly recommend reading through the Ledger documentation about the basics
; of accounting with Ledger
;     https://www.ledger-cli.org/3.0/doc/ledger3.html#Principles-of-Accounting-with-Ledger

; Lots more information about this format can be found on the
; Ledger CLI homepage. Please note however that not quite all
; of the Ledger CLI functionality is supported by this plugin.
;     https://www.ledger-cli.org

; You can add transactions here easily using the "Add transaction"
; command in Obsidian. You can even make a shortcut to it on your
; mobile phone homescreen. See the README for more information:
;     https://github.com/hartenbergerma/pocket-ledger

; If you have questions or run into a problem, please search the
; existing GitHub issues, and create a new one if needed:
;     https://github.com/hartenbergerma/pocket-ledger/issues
`;

  /**
   * updateTransactionCache is called whenever a modification to the ledger file
   * is detected. The file will be reparsed and the txCache on this object will
   * be replaced. Subscriptions will be notified with the new txCache.
   */
  private readonly updateTransactionCache = async (): Promise<void> => {
    this.txCache = await getTransactionCache(
      this.app.metadataCache,
      this.app.vault,
      this.settings,
      this.settings.ledgerFile,
    );

    this.txCacheSubscriptions.forEach((fn) => fn(this.txCache));
  };

  private readonly handleProtocolAction = async (
    params: ObsidianProtocolData,
  ): Promise<void> => {
    // TODO: Support pre-populating fields, or even completely skipping the form
    // by passing the correct data here.
    const ledgerFile = await this.createLedgerFileIfMissing();
    new LedgerModifier(this, ledgerFile).openExpenseModal('new');
  };

  /**
   * maybeShowDashboard switches the active leaf to the Ledger dashboard view
   * when it is showing the configured ledger file as Markdown. This is only a
   * backstop for views that already existed before the setViewState patch was
   * installed (i.e. the plugin was enabled or updated with the file already
   * open); every regular open path is handled by the patch itself.
   */
  private readonly maybeShowDashboard = (file: TFile | null): void => {
    if (!file || file.path !== this.settings.ledgerFile) {
      return;
    }
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.file?.path !== this.settings.ledgerFile) {
      return;
    }
    void view.leaf.setViewState({
      type: LedgerViewType,
      state: { file: this.settings.ledgerFile },
      popstate: true,
    } as ViewState);
  };

  /**
   * maybeShowDashboardOnReadingMode brings the dashboard back when the
   * configured ledger file is switched from editing to reading mode. The
   * dashboard's pencil action opens the file as raw Markdown in source mode
   * for editing; toggling that view to reading mode signals the user is done,
   * and the dashboard is the file's reading view.
   */
  private readonly maybeShowDashboardOnReadingMode = (): void => {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      return;
    }
    const leaf = view.leaf;
    const state = view.getState();
    if (state?.file !== this.settings.ledgerFile) {
      return;
    }
    if (state?.mode !== 'preview') {
      return;
    }
    // Returning to the dashboard ends this leaf's raw-editing session, so
    // future opens of the ledger file in it become the dashboard again.
    this.markdownOverrides.delete(leafIdOf(leaf));
    void leaf.setViewState({
      type: LedgerViewType,
      state: { file: state.file },
      popstate: true,
    } as ViewState);
  };
}

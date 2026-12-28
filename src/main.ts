import {
  PREFIX_SETTING,
  PrefixType,
  renameAccountPrefix,
  renameIsSafe,
  renamePreview,
} from './account-prefix';
import {
  renamedPath,
  renameLinks,
  resolveAttachmentFolder,
} from './attachment-utils';
import { exampleLedger } from './example-ledger';
import { getTransactionCache, LedgerModifier } from './file-interface';
import { tidyPrefix } from './form-utils';
import { billIcon } from './graphics';
import { LedgerLinks } from './ledger-links';
import { LedgerView, LedgerViewType } from './ledgerview';
import { RenamePrefixChoice, RenamePrefixModal } from './modals';
import type { TransactionCache } from './parser';
import { ISettings, settingsWithDefaults } from './settings';
import { SettingsTab } from './settings-tab';
import { untypedAccounts } from './transaction-utils';
import { Tutorial } from './tutorial';
import { ADD_RIBBON_LABEL, DASHBOARD_RIBBON_LABEL } from './ui/tutorialSteps';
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
 * The icons of the plugin's commands and sidebar buttons. Each command has its
 * own: on phones, Obsidian shows the commands in its navigation bar by icon.
 */
const ADD_ICON = 'ledger';
const DASHBOARD_ICON = 'trending-up';
const TUTORIAL_ICON = 'graduation-cap';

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

  /** The plugin's buttons in Obsidian's sidebar. */
  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  public sidebarButtons: { add: HTMLElement; dashboard: HTMLElement };

  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  private txCacheSubscriptions: ((txCache: TransactionCache) => void)[];

  // Leaves (by id) in which the user deliberately opened the ledger file as
  // raw Markdown via the dashboard's pencil action. The setViewState patch
  // below leaves these alone; everywhere else the ledger file always opens as
  // the dashboard.
  private readonly markdownOverrides = new Set<string>();

  private renameQueue: Promise<void> = Promise.resolve();

  // @ts-ignore  - Not initialized in the constructor due to how Obsidian
  // plugins are initialized.
  private ledgerLinks: LedgerLinks;

  public async onload(): Promise<void> {
    this.txCacheSubscriptions = [];

    await this.loadSettings();
    this.addSettingTab(new SettingsTab(this));
    this.tutorial = new Tutorial(this);

    this.ledgerLinks = new LedgerLinks(
      this.app,
      () => this.settings.ledgerFile,
    );
    this.register(() => this.ledgerLinks.remove());
    this.registerEvent(
      this.app.metadataCache.on('resolve', (file: TFile) => {
        this.ledgerLinks.onResolve(file);
      }),
    );

    addIcon(ADD_ICON, billIcon);
    this.sidebarButtons = {
      add: this.addRibbonIcon(ADD_ICON, ADD_RIBBON_LABEL, () => {
        void this.openAddForm();
      }),
      dashboard: this.addRibbonIcon(
        DASHBOARD_ICON,
        DASHBOARD_RIBBON_LABEL,
        () => {
          void this.openLedgerDashboard();
        },
      ),
    };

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
      icon: ADD_ICON,
      callback: () => {
        void this.openAddForm();
      },
    });

    this.addCommand({
      id: 'open-dashboard',
      name: 'Open dashboard',
      icon: DASHBOARD_ICON,
      callback: () => {
        void this.openLedgerDashboard();
      },
    });

    // The id is the old "Reset tutorial" command's, so hotkeys keep working.
    this.addCommand({
      id: 'reset-tutorial',
      name: 'Start tutorial',
      icon: TUTORIAL_ICON,
      callback: async () => {
        // Before the dashboard opens, which would go on with a tour left
        // halfway.
        this.tutorial.reset();
        const leaf = await this.openLedgerDashboard();
        this.tutorial.startSoon(leaf);
      },
    });

    this.app.workspace.onLayoutReady(() => {
      void this.updateTransactionCache();
      // Before the layout is ready, this event fires for every existing file.
      this.registerEvent(
        this.app.vault.on('create', () => this.ledgerLinks.onCreate()),
      );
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
   * showDashboard brings the dashboard back in a leaf that shows the ledger
   * file as text.
   */
  public readonly showDashboard = (leaf: WorkspaceLeaf): void => {
    // Returning to the dashboard ends this leaf's raw-editing session, so
    // future opens of the ledger file in it become the dashboard again.
    this.markdownOverrides.delete(leafIdOf(leaf));
    void leaf.setViewState({
      type: LedgerViewType,
      state: { file: this.settings.ledgerFile },
      popstate: true,
    } as ViewState);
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
   * changeAccountPrefix saves a new account prefix. If the ledger file has
   * accounts with the old one, it first asks whether to rename them; cancelling
   * keeps the old prefix.
   */
  public readonly changeAccountPrefix = async (
    type: PrefixType,
    newPrefix: string,
  ): Promise<void> => {
    const key = PREFIX_SETTING[type];
    const oldPrefix = tidyPrefix(this.settings[key]);
    const file = this.app.vault.getAbstractFileByPath(this.settings.ledgerFile);
    if (file instanceof TFile) {
      const preview = renamePreview(
        await this.app.vault.read(file),
        oldPrefix,
        newPrefix,
      );
      if (preview.count > 0) {
        const choice = await new Promise<RenamePrefixChoice>((resolve) =>
          new RenamePrefixModal(
            this.app,
            oldPrefix,
            newPrefix,
            preview,
            resolve,
          ).open(),
        );
        if (choice === 'cancel') {
          return;
        }
        if (choice === 'rename') {
          await this.renameAccounts(file, type, newPrefix);
          return;
        }
      }
    }
    this.settings[key] = newPrefix;
    await this.saveSettings();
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
      exampleLedger(this.settings, window.moment()),
    );
    await this.updateTransactionCache();
    return created;
  };

  /**
   * updateLinksAfterRename rewrites links in the ledger file that pointed at
   * `oldPath` (a file, or a folder containing linked files) to `newPath`.
   */
  /** openSettings opens Pocket Ledger's tab of Obsidian's settings. */
  public readonly openSettings = (): void => {
    // Obsidian's settings window is not part of its public API.
    const setting = (
      this.app as unknown as {
        setting?: { open(): void; openTabById(id: string): void };
      }
    ).setting;
    setting?.open();
    setting?.openTabById(this.manifest.id);
  };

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

  /**
   * renameAccounts changes an account prefix in the settings and in the ledger
   * file. Unless both can be changed, both stay as they are.
   */
  private readonly renameAccounts = async (
    file: TFile,
    type: PrefixType,
    newPrefix: string,
  ): Promise<void> => {
    const key = PREFIX_SETTING[type];
    const before = this.settings[key];
    const oldPrefix = tidyPrefix(before);
    let count = 0;
    // The setting changes first: the dashboard reads the file again as soon as
    // it is written.
    this.settings[key] = newPrefix;
    try {
      await this.app.vault.process(file, (data) => {
        const renamed = renameAccountPrefix(data, oldPrefix, newPrefix);
        if (
          !renameIsSafe(
            data,
            renamed.contents,
            oldPrefix,
            newPrefix,
            this.settings,
          )
        ) {
          throw new Error('the renamed ledger file would read differently');
        }
        count = renamed.count;
        return renamed.contents;
      });
    } catch (e) {
      this.settings[key] = before;
      this.refreshLedgerFile();
      console.error('ledger: renaming accounts failed', e);
      new Notice(
        'The accounts could not be renamed. The ledger file and the account prefix were not changed.',
      );
      return;
    }
    await this.saveSettings();
    new Notice(
      `Renamed ${oldPrefix} to ${newPrefix} in ${count} line${count === 1 ? '' : 's'}`,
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

  /**
   * updateTransactionCache is called whenever a modification to the ledger file
   * is detected. The file will be reparsed and the txCache on this object will
   * be replaced. Subscriptions will be notified with the new txCache.
   */
  private readonly updateTransactionCache = async (): Promise<void> => {
    // Separate from parsing, so that a file that cannot be parsed still
    // protects its attachments.
    this.ledgerLinks
      .refresh()
      .catch((e) => console.error('ledger: reading the links failed', e));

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
    await this.openAddForm();
  };

  /**
   * openAddForm opens the form for a new transaction (the sidebar button, the
   * command and obsidian://ledger). While accounts in the ledger file have no
   * account type, it opens the dashboard instead, which says what to do
   * about them.
   */
  private readonly openAddForm = async (): Promise<void> => {
    const ledgerFile = await this.createLedgerFileIfMissing();
    if (this.txCache && untypedAccounts(this.txCache).length > 0) {
      await this.openLedgerDashboard();
      return;
    }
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
    this.showDashboard(leaf);
  };
}

import { LedgerModifier } from './file-interface';
import LedgerPlugin from './main';
import { EnhancedTransaction } from './parser';
import { RecurringTransaction } from './recurring';
import { emptyTransaction } from './transaction-utils';
import type { OwnLedgerStart } from './tutorial';
import { EditTransaction } from './ui/EditTransaction';
import {
  keyboardOpen,
  onVisibleAreaChange,
  visibleBounds,
} from './ui/viewport';
import { App, Modal } from 'obsidian';
import React from 'react';
import ReactDOM from 'react-dom';

export type Operation = 'new' | 'clone' | 'modify';

/** LedgerModal is a dialog with the corners of the plugin (see styles.css). */
abstract class LedgerModal extends Modal {
  constructor(app: App) {
    super(app);
    this.modalEl.addClass('ledger-corners');
  }
}

/**
 * ConfirmModal presents a simple confirmation dialog with a cancel and a
 * confirm button. The provided callback is only invoked if the user clicks the
 * confirm button.
 */
export class ConfirmModal extends LedgerModal {
  private readonly titleText: string;
  private readonly bodyText: string;
  private readonly confirmText: string;
  private readonly onConfirm: () => void;
  private readonly cancelText: string;
  private readonly onCancel?: () => void;
  private confirmed = false;

  constructor(
    app: App,
    titleText: string,
    bodyText: string,
    confirmText: string,
    onConfirm: () => void,
    cancelText = 'Cancel',
    // Called when the dialog is dismissed without confirming (by any means).
    onCancel?: () => void,
  ) {
    super(app);
    this.titleText = titleText;
    this.bodyText = bodyText;
    this.confirmText = confirmText;
    this.onConfirm = onConfirm;
    this.cancelText = cancelText;
    this.onCancel = onCancel;
  }

  public onOpen = (): void => {
    this.titleEl.setText(this.titleText);
    this.contentEl.createEl('p', { text: this.bodyText });

    const buttonContainer = this.contentEl.createDiv({
      cls: 'modal-button-container',
    });
    const cancelButton = buttonContainer.createEl('button', {
      text: this.cancelText,
    });
    cancelButton.addEventListener('click', () => this.close());

    const confirmButton = buttonContainer.createEl('button', {
      text: this.confirmText,
      cls: 'mod-warning',
    });
    confirmButton.addEventListener('click', () => {
      this.confirmed = true;
      this.onConfirm();
      this.close();
    });
  };

  public onClose = (): void => {
    this.contentEl.empty();
    if (!this.confirmed) {
      this.onCancel?.();
    }
  };
}

/**
 * StartOwnLedgerModal offers the two ways to replace the example ledger with
 * one's own: start from scratch, or paste a ledger one already has.
 */
export class StartOwnLedgerModal extends LedgerModal {
  private readonly onChoose: (choice: OwnLedgerStart) => void;

  constructor(app: App, onChoose: (choice: OwnLedgerStart) => void) {
    super(app);
    this.onChoose = onChoose;
  }

  public onOpen = (): void => {
    this.modalEl.addClass('ledger-start-modal');
    this.titleEl.setText('Start your own ledger');
    const choices = this.contentEl.createDiv({ cls: 'ledger-start-choices' });
    const choice = (text: string, value: OwnLedgerStart): void => {
      const button = choices.createEl('button', { text, cls: 'mod-cta' });
      button.addEventListener('click', () => {
        this.close();
        this.onChoose(value);
      });
    };
    choice('Start from scratch', 'scratch');
    choice('Paste a ledger you already have', 'paste');

    const buttonContainer = this.contentEl.createDiv({
      cls: 'modal-button-container',
    });
    buttonContainer
      .createEl('button', { text: 'Cancel' })
      .addEventListener('click', () => this.close());
  };

  public onClose = (): void => {
    this.contentEl.empty();
  };
}

/** What to do about the accounts that have the old account prefix. */
export type RenamePrefixChoice = 'rename' | 'setting' | 'cancel';

/**
 * RenamePrefixModal asks, after an account prefix was changed in the settings,
 * whether to rename the accounts in the ledger file. onChoose is called once
 * the dialog has closed; closing it without a choice cancels the change.
 */
export class RenamePrefixModal extends LedgerModal {
  private readonly oldPrefix: string;
  private readonly newPrefix: string;
  private readonly preview: { count: number; merges: boolean };
  private readonly onChoose: (choice: RenamePrefixChoice) => void;
  private choice: RenamePrefixChoice = 'cancel';

  constructor(
    app: App,
    oldPrefix: string,
    newPrefix: string,
    preview: { count: number; merges: boolean },
    onChoose: (choice: RenamePrefixChoice) => void,
  ) {
    super(app);
    this.oldPrefix = oldPrefix;
    this.newPrefix = newPrefix;
    this.preview = preview;
    this.onChoose = onChoose;
  }

  public onOpen = (): void => {
    const { count, merges } = this.preview;
    this.titleEl.setText('Rename accounts');
    const question = this.contentEl.createEl('p');
    question.appendText('The ledger file contains accounts that start with ');
    question.createEl('b', { text: this.oldPrefix });
    question.appendText('. Rename them to start with ');
    question.createEl('b', { text: this.newPrefix });
    question.appendText(
      `? This changes ${count} line${count === 1 ? '' : 's'}.`,
    );
    if (merges) {
      const note = this.contentEl.createEl('p');
      note.appendText('Accounts that start with ');
      note.createEl('b', { text: this.newPrefix });
      note.appendText(
        ' already exist. Renaming cannot be undone by changing the prefix back.',
      );
    }
    this.contentEl.createEl('p', {
      text: 'It is recommended to back up the ledger file before renaming.',
    });

    const buttonContainer = this.contentEl.createDiv({
      cls: 'modal-button-container',
    });
    const button = (
      text: string,
      choice: RenamePrefixChoice,
      cls?: string,
    ): void => {
      buttonContainer
        .createEl('button', { text, cls })
        .addEventListener('click', () => {
          this.choice = choice;
          this.close();
        });
    };
    button('Cancel', 'cancel');
    button('Change setting only', 'setting');
    button('Rename', 'rename', 'mod-cta');
  };

  public onClose = (): void => {
    this.contentEl.empty();
    this.onChoose(this.choice);
  };
}

/**
 * RecurringAcceptModal lets the user add an occurrence of a recurring
 * transaction (adjusting its date) or skip the occurrence. In both cases the
 * schedule advances to its next regular occurrence; the chosen date only affects
 * the transaction that is written when adding.
 */
export class RecurringAcceptModal extends LedgerModal {
  private readonly payee: string;
  private readonly total: string;
  private readonly defaultDate: string;
  private readonly onAdd: (dateISO: string) => void;
  private readonly onSkip: () => void;

  constructor(
    app: App,
    payee: string,
    total: string,
    defaultDate: string,
    onAdd: (dateISO: string) => void,
    onSkip: () => void,
  ) {
    super(app);
    this.payee = payee;
    this.total = total;
    this.defaultDate = defaultDate;
    this.onAdd = onAdd;
    this.onSkip = onSkip;
  }

  public onOpen = (): void => {
    this.titleEl.setText('Add or skip recurring transaction');
    this.contentEl.createEl('p', {
      text: `Add "${this.payee}" for ${this.total} to your ledger, or skip this occurrence.`,
    });

    // Laid out by .ledger-recurring-accept-date in styles.css; the date field
    // and the Today button keep only the width they need.
    const dateSetting = this.contentEl.createDiv({
      cls: 'ledger-recurring-accept-date',
    });
    dateSetting.createEl('label', { text: 'Date' });
    const dateInput = dateSetting.createEl('input', { type: 'date' });
    dateInput.value = this.defaultDate;

    // The due date of an overdue schedule can lie well in the past, so offer a
    // one-click way to date the transaction to the day it is actually added.
    const todayButton = dateSetting.createEl('button', { text: 'Today' });
    todayButton.addEventListener('click', () => {
      dateInput.value = window.moment().format('YYYY-MM-DD');
    });

    const buttonContainer = this.contentEl.createDiv({
      cls: 'modal-button-container',
    });

    // No explicit Cancel button: the modal's own "×" in the top-right corner
    // already dismisses the dialog, so a Cancel button would be redundant.
    const skipButton = buttonContainer.createEl('button', { text: 'Skip' });
    skipButton.addEventListener('click', () => {
      this.onSkip();
      this.close();
    });

    const addButton = buttonContainer.createEl('button', {
      text: 'Add',
      cls: 'mod-cta',
    });
    addButton.addEventListener('click', () => {
      this.onAdd(dateInput.value || this.defaultDate);
      this.close();
    });
  };

  public onClose = (): void => {
    this.contentEl.empty();
  };
}

export class AddExpenseModal extends LedgerModal {
  private readonly plugin: LedgerPlugin;
  private readonly updater: LedgerModifier;
  private readonly operation: Operation;
  private readonly initialState: EnhancedTransaction;
  private readonly initialRecurring?: RecurringTransaction;
  private readonly onCloseCallback?: () => void;
  // Whether the form holds unsaved changes. Closing a dirty form (with ×,
  // Escape or a click outside) first asks whether to discard them.
  private dirty = false;
  // Set once the form may close without asking (saved, deleted or discarded).
  private closeConfirmed = false;
  private discardPromptOpen = false;
  // Set while the (already hidden) form is waiting to be torn down.
  private closing = false;
  private stopWatchingViewport?: () => void;

  constructor(
    plugin: LedgerPlugin,
    updater: LedgerModifier,
    operation: Operation,
    initialState?: EnhancedTransaction,
    initialRecurring?: RecurringTransaction,
    onClose?: () => void,
  ) {
    super(plugin.app);
    this.plugin = plugin;
    this.updater = updater;
    this.operation = operation;
    this.initialState = initialState || emptyTransaction;
    this.initialRecurring = initialRecurring;
    this.onCloseCallback = onClose;
  }

  public onOpen = (): void => {
    // Scoped classes so the mobile positioning overrides in styles.css only
    // affect this modal.
    this.modalEl.addClass('ledger-modal');
    this.containerEl.addClass('ledger-modal-container');
    this.containerEl.addEventListener(
      'pointerdown',
      this.onOutsidePointerDown,
      true,
    );
    this.containerEl.addEventListener('click', this.onOutsideClick, true);

    // Keep the form above the on-screen keyboard (see styles.css).
    this.updateVisibleArea();
    this.stopWatchingViewport = onVisibleAreaChange(this.updateVisibleArea);

    ReactDOM.render(
      React.createElement(EditTransaction, {
        currencySymbol: this.plugin.settings.currencySymbol,
        initialState: this.initialState,
        initialRecurring: this.initialRecurring,
        operation: this.operation,
        variant: 'modal',
        autoFocus: this.operation === 'new',
        updater: this.updater,
        txCache: this.plugin.txCache,
        onDirtyChange: (dirty: boolean) => {
          this.dirty = dirty;
        },
        // Saving or deleting closes the form without asking.
        close: () => this.closeWithoutPrompt(),
        // Cancel behaves like ×: it asks first if there are unsaved changes.
        onCancel: () => this.close(),
      }),
      this.contentEl,
    );
  };

  public onClose = (): void => {
    this.stopWatchingViewport?.();
    this.containerEl.removeEventListener(
      'pointerdown',
      this.onOutsidePointerDown,
      true,
    );
    this.containerEl.removeEventListener('click', this.onOutsideClick, true);
    ReactDOM.unmountComponentAtNode(this.contentEl);
    this.contentEl.empty();
    this.onCloseCallback?.();
  };

  /**
   * close is what Obsidian calls for ×, Escape and background clicks. With
   * unsaved changes it asks first and only closes once they are discarded.
   */
  public close(): void {
    if (!this.dirty || this.closeConfirmed) {
      this.closeNow();
      return;
    }
    if (this.discardPromptOpen) {
      return;
    }
    this.discardPromptOpen = true;
    new ConfirmModal(
      this.app,
      'Discard changes?',
      'You have unsaved changes. Do you want to discard them?',
      'Yes',
      () => this.closeWithoutPrompt(),
      'No',
      () => {
        this.discardPromptOpen = false;
      },
    ).open();
  }

  private closeWithoutPrompt(): void {
    this.closeConfirmed = true;
    this.closeNow();
  }

  /**
   * closeNow hides the form immediately and tears it down on the next tick.
   * Closing runs onClose synchronously (unmounting the form and re-rendering
   * the dashboard lists via the close callback) and Obsidian may animate the
   * modal out; hiding first lets the browser repaint at once, so the form
   * disappears without delay.
   */
  private closeNow(): void {
    if (this.closing) {
      return;
    }
    this.closing = true;
    this.containerEl.addClass('ledger-modal-hidden');
    window.setTimeout(() => super.close(), 0);
  }

  /**
   * updateVisibleArea tells the stylesheet how much of the screen the
   * on-screen keyboard covers (--ledger-keyboard) and marks the window as
   * short when little room is left above it (a phone in landscape), so the
   * sheet can drop its title and use all of it.
   */
  private readonly updateVisibleArea = (): void => {
    const bounds = visibleBounds();
    const covered = Math.max(0, window.innerHeight - bounds.bottom);
    this.containerEl.style.setProperty('--ledger-keyboard', `${covered}px`);
    // The keyboard covers the phone's bottom safe area, so the sheet does not
    // need to keep clear of it while the keyboard is up.
    this.containerEl.toggleClass('ledger-keyboard-open', keyboardOpen());
    this.containerEl.toggleClass(
      'ledger-sheet-short',
      bounds.bottom - bounds.top < 340,
    );
  };

  private readonly isOutside = (e: Event): boolean =>
    !this.modalEl.contains(e.target as Node);

  /**
   * Obsidian closes a modal on the click that follows a press on its
   * background, which on touch screens arrives noticeably late. React as soon
   * as the pointer goes down outside the form instead: close it, or ask
   * whether to discard its changes.
   */
  private readonly onOutsidePointerDown = (e: PointerEvent): void => {
    if (!this.isOutside(e) || e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.close();
    swallowNextClick();
  };

  // The press already handled the outside click; keep Obsidian's own handler
  // from closing the form (or the discard prompt) a second time.
  private readonly onOutsideClick = (e: MouseEvent): void => {
    if (this.isOutside(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
}

/**
 * swallowNextClick drops the click that follows a press which closed a modal.
 * Without it, on touch screens that click lands on whatever is now under the
 * finger: the card that was just edited (reopening it) or the background of
 * the discard prompt (dismissing it right away).
 */
const swallowNextClick = (): void => {
  const swallow = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    cleanup();
  };
  const cleanup = (): void => {
    window.removeEventListener('click', swallow, true);
    window.clearTimeout(timer);
  };
  window.addEventListener('click', swallow, true);
  const timer = window.setTimeout(cleanup, 600);
};

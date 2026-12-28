import { LedgerModifier } from '../file-interface';
import { ConfirmModal, Operation } from '../modals';
import { EnhancedTransaction, TransactionCache } from '../parser';
import { RecurringTransaction } from '../recurring';
import { ISettings } from '../settings';
import { emptyTransaction } from '../transaction-utils';
import { EditTransaction } from './EditTransaction';
import { ensureVisible } from './viewport';
import React from 'react';

/**
 * Editing inside the dashboard: clicking a card opens the transaction form in
 * that card. Only one card is open at a time, across the transaction and the
 * recurring list. Closing a form with unsaved changes, or opening another card
 * while it has some, first asks whether to discard them.
 *
 * Keys: `tx:<key>` for a transaction, `rt:<id>` for a schedule and NEW_KEY for
 * a new transaction (shown as a card at the top of the transaction list).
 */
export const NEW_KEY = 'new';

interface InlineEditorApi {
  openKey: string | null;
  // Open the card with this key, or close the open one (null). Asks first if
  // the open form has unsaved changes.
  request: (key: string | null) => void;
  // Close without asking (after saving or deleting).
  closeNow: () => void;
  setDirty: (dirty: boolean) => void;
}

const InlineEditorContext = React.createContext<InlineEditorApi | null>(null);

export const useInlineEditor = (): InlineEditorApi | null =>
  React.useContext(InlineEditorContext);

/**
 * LeaveGuard lets the dashboard's view ask before it shows something else
 * (another file, the Markdown editor) while a form has unsaved changes.
 */
export interface LeaveGuard {
  hasUnsavedChanges: () => boolean;
  // Asks whether to discard the changes; true closes the form.
  confirmDiscard: () => Promise<boolean>;
}

export const InlineEditorProvider: React.FC<{
  updater: LedgerModifier;
  registerLeaveGuard?: (guard: LeaveGuard | null) => void;
}> = ({ updater, registerLeaveGuard, children }): JSX.Element => {
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const openKeyRef = React.useRef(openKey);
  openKeyRef.current = openKey;
  const dirty = React.useRef(false);
  const prompting = React.useRef<Promise<boolean> | null>(null);

  const switchTo = React.useCallback((key: string | null) => {
    dirty.current = false;
    openKeyRef.current = key;
    setOpenKey(key);
  }, []);

  const hasUnsavedChanges = React.useCallback(
    () => dirty.current && openKeyRef.current !== null,
    [],
  );

  // Resolves true at once without unsaved changes, otherwise after asking.
  // A second request while the dialog is up gets the same answer.
  const confirmDiscard = React.useCallback((): Promise<boolean> => {
    if (!hasUnsavedChanges()) {
      return Promise.resolve(true);
    }
    if (!prompting.current) {
      prompting.current = new Promise<boolean>((resolve) => {
        new ConfirmModal(
          updater.app,
          'Discard changes?',
          'You have unsaved changes. Do you want to discard them?',
          'Discard',
          () => resolve(true),
          'Keep editing',
          () => resolve(false),
        ).open();
      }).then((discard) => {
        prompting.current = null;
        return discard;
      });
    }
    return prompting.current;
  }, [updater, hasUnsavedChanges]);

  React.useEffect(() => {
    if (!registerLeaveGuard) {
      return;
    }
    registerLeaveGuard({
      hasUnsavedChanges,
      confirmDiscard: () =>
        confirmDiscard().then((discard) => {
          if (discard) {
            switchTo(null);
          }
          return discard;
        }),
    });
    return () => registerLeaveGuard(null);
  }, [registerLeaveGuard, hasUnsavedChanges, confirmDiscard, switchTo]);

  const api = React.useMemo<InlineEditorApi>(
    () => ({
      openKey,
      request: (key) => {
        if (key === openKey || prompting.current) {
          return;
        }
        // Without unsaved changes switch at once, within the click that asked.
        if (!hasUnsavedChanges()) {
          switchTo(key);
          return;
        }
        void confirmDiscard().then((discard) => {
          if (discard) {
            switchTo(key);
          }
        });
      },
      closeNow: () => switchTo(null),
      setDirty: (value) => {
        dirty.current = value;
      },
    }),
    [openKey, confirmDiscard, hasUnsavedChanges, switchTo],
  );

  return (
    <InlineEditorContext.Provider value={api}>
      {children}
    </InlineEditorContext.Provider>
  );
};

/**
 * InlineForm is the transaction form as shown inside a card. It scrolls itself
 * into view when it opens.
 */
export const InlineForm: React.FC<{
  editor: InlineEditorApi;
  updater: LedgerModifier;
  txCache: TransactionCache;
  settings: ISettings;
  operation: Operation;
  tx?: EnhancedTransaction;
  recurring?: RecurringTransaction;
  autoFocus?: boolean;
}> = (props): JSX.Element => {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    // Clicking a card replaces the clicked element with this form, which
    // leaves the focus nowhere. Take it, so Escape reaches the form. (A form
    // that focuses a field itself does so a little later.)
    if (!props.autoFocus) {
      ref.current?.focus({ preventScroll: true });
    }
    // After the card has grown, scroll just enough to show the whole card
    // (or as much of it as fits, keeping its top in view), clear of the
    // phone's floating navigation bar.
    window.setTimeout(() => {
      const card = ref.current?.closest<HTMLElement>('.ledger-card');
      if (card) {
        ensureVisible(card);
      }
    }, 30);
  }, []);

  // A click elsewhere in the dashboard closes the form, asking first if it has
  // unsaved changes. Clicks outside the dashboard view (other panes, and the
  // suggestion lists, menus and dialogs Obsidian puts on the page body) leave
  // it open. Another card, or the add button, opens its own form instead: by
  // the time this listener runs, this form is gone (or the prompt is up).
  const editorRef = React.useRef(props.editor);
  editorRef.current = props.editor;
  React.useLayoutEffect(() => {
    const doc = ref.current?.ownerDocument;
    if (!doc) {
      return;
    }
    // Whether a click lands inside the dashboard but outside this card.
    const isOutside = (target: EventTarget | null): boolean => {
      const form = ref.current;
      const card = form?.closest('.ledger-card') ?? form;
      const view = form?.closest('.view-content');
      return (
        !!card &&
        !!view &&
        target instanceof Node &&
        view.contains(target) &&
        !card.contains(target)
      );
    };
    // Only a click that also starts outside: dragging a text selection out of
    // a field ends with a click on the common parent.
    let downOutside = false;
    const onPointerDown = (e: PointerEvent): void => {
      downOutside = isOutside(e.target);
    };
    const onClick = (e: MouseEvent): void => {
      if (downOutside && isOutside(e.target)) {
        editorRef.current.request(null);
      }
      downOutside = false;
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('click', onClick);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('click', onClick);
    };
  }, []);

  return (
    <div
      className="ledger-card-form"
      ref={ref}
      // Focusable, so clicks on the form's background keep the focus (and
      // with it Escape) inside the form.
      tabIndex={-1}
      onKeyDown={(e) => {
        // Escape is Cancel, unless something inside (a suggestion list, a
        // search field) has already used it.
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          props.editor.request(null);
        }
        // Ctrl/Cmd+Enter while the card itself has the focus. In a field, the
        // form handles it (EditTransaction). The button is disabled while the
        // form is being saved, so nothing is saved twice.
        if (
          e.key === 'Enter' &&
          (e.ctrlKey || e.metaKey) &&
          !e.repeat &&
          e.target === e.currentTarget
        ) {
          e.preventDefault();
          e.currentTarget
            .querySelector<HTMLButtonElement>('button[type="submit"]')
            ?.click();
        }
      }}
    >
      <EditTransaction
        variant="inline"
        currencySymbol={props.settings.currencySymbol}
        initialState={props.tx ?? emptyTransaction}
        initialRecurring={props.recurring}
        operation={props.operation}
        updater={props.updater}
        txCache={props.txCache}
        onDirtyChange={props.editor.setDirty}
        close={props.editor.closeNow}
        onCancel={() => props.editor.request(null)}
        autoFocus={props.autoFocus}
      />
    </div>
  );
};

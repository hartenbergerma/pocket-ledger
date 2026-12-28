import type { EnhancedExpenseLine } from '../parser';
import { shortenAccountName, TransactionKind } from '../transaction-utils';
import React from 'react';

/**
 * Shared machinery for the card-based lists (transactions and recurring
 * transactions), used on both mobile and desktop.
 *
 * A list picks one of three card layouts depending on how much room there is:
 *
 * - compact (phones): the pieces stacked on the left, the amount (and any
 *   action button) on the right.
 * - tall (only used by lists with more details than fit on one line): like
 *   medium, but each detail gets its own line below `date payee`.
 * - medium: `date payee` with the details below it on the left, the amount
 *   (and any action button) on the right.
 * - wide: everything on a single line, with aligned columns.
 *
 * The choice is made from the real (unwrapped) widths of each piece, measured
 * in a hidden layer: every element carrying a `data-measure="<name>"`
 * attribute contributes to the width of column `<name>`, which is the width of
 * its longest entry. A layout is only used when those columns fit side by
 * side, so the columns always stay aligned across cards.
 */
export type CardLayout = 'compact' | 'tall' | 'medium' | 'wide';

// Horizontal gap between the pieces of a medium/wide card row.
export const CARD_GAP = 12;
// Horizontal padding (10px each side) plus the 1px borders of a card.
const CARD_CHROME = 22;

/** Column name → width (px) of the longest entry in that column. */
export type ColumnWidths = Record<string, number>;

export interface CardLayoutChoice {
  layout: CardLayout;
  // Column widths (px) applied as `--ledger-card-<name>-w` CSS variables to
  // keep the pieces aligned across cards.
  widths?: ColumnWidths;
  // Compact only: the payee goes on its own line below the date, because
  // `date payee` does not fit on one line for every card.
  stackDate?: boolean;
}

/**
 * A layout chooser gets the measured column widths and a `fits` check against
 * the width available inside a card, and returns the roomiest layout that
 * fits.
 */
export type CardLayoutChooser = (
  widths: ColumnWidths,
  fits: (needed: number) => boolean,
) => CardLayoutChoice;

const sameChoice = (a: CardLayoutChoice, b: CardLayoutChoice): boolean =>
  a.layout === b.layout &&
  !!a.stackDate === !!b.stackDate &&
  JSON.stringify(a.widths ?? {}) === JSON.stringify(b.widths ?? {});

/**
 * useCardLayout measures the hidden layer and watches the list's width,
 * returning the layout to render. The measurements only depend on the rows
 * (not on the chosen layout), so switching layouts can't feed back into the
 * decision.
 */
export const useCardLayout = (
  rootRef: React.RefObject<HTMLDivElement>,
  measureRef: React.RefObject<HTMLDivElement>,
  rowsKey: unknown,
  choose: CardLayoutChooser,
): CardLayoutChoice => {
  const [choice, setChoice] = React.useState<CardLayoutChoice>({
    layout: 'compact',
  });
  const measured = React.useRef<ColumnWidths | null>(null);

  const update = React.useCallback(() => {
    const root = rootRef.current;
    const widths = measured.current;
    let next: CardLayoutChoice = { layout: 'compact' };
    if (root && widths && root.clientWidth > 0) {
      const avail = root.clientWidth - CARD_CHROME;
      // Round up and add a pixel of slack so sub-pixel widths never wrap.
      next = choose(widths, (needed) => Math.ceil(needed) + 1 <= avail);
    }
    setChoice((prev) => (sameChoice(prev, next) ? prev : next));
  }, [rootRef, choose]);

  React.useLayoutEffect(() => {
    const layer = measureRef.current;
    if (!layer) {
      measured.current = null;
    } else {
      const widths: ColumnWidths = {};
      layer.querySelectorAll<HTMLElement>('[data-measure]').forEach((el) => {
        const name = el.dataset.measure ?? '';
        const width = Math.ceil(el.getBoundingClientRect().width);
        widths[name] = Math.max(widths[name] ?? 0, width);
      });
      measured.current = widths;
    }
    update();
  }, [rowsKey, measureRef, update]);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => update());
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef, update]);

  return choice;
};

/**
 * cardListProps returns the className and the column width CSS variables to
 * put on the list's root element for the chosen layout.
 */
export const cardListProps = (
  choice: CardLayoutChoice,
): { className: string; style: React.CSSProperties } => {
  const style: Record<string, string> = {};
  Object.entries(choice.widths ?? {}).forEach(([name, width]) => {
    style[`--ledger-card-${name}-w`] = `${width}px`;
  });
  return {
    className: `ledger-card-layout-${choice.layout}${
      choice.stackDate ? ' ledger-card-date-stacked' : ''
    }`,
    style,
  };
};

/**
 * CardFormTitle is the title row of a card whose edit form is open, in place
 * of its summary. Clicking it closes the form.
 */
export const CardFormTitle: React.FC<{
  title: string;
  onClose: () => void;
}> = ({ title, onClose }): JSX.Element => (
  <div
    className="ledger-card-head"
    aria-label="Close the form"
    {...cardEditProps(onClose)}
  >
    <span className="ledger-card-title">{title}</span>
  </div>
);

/**
 * cardEditProps makes a whole card open its edit form: on click, and on
 * Enter/Space when focused. Clicks on interactive elements inside the card
 * (e.g. a tag pill that filters the list, or the Add/Skip button) keep their
 * own behaviour.
 */
export const cardEditProps = (
  onEdit: () => void,
): {
  role: string;
  tabIndex: number;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
} => ({
  role: 'button',
  tabIndex: 0,
  onClick: (e) => {
    const target = e.target as HTMLElement;
    const inner = target.closest('button, a, input, .clickable');
    if (inner && inner !== e.currentTarget && e.currentTarget.contains(inner)) {
      return;
    }
    onEdit();
  },
  onKeyDown: (e) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onEdit();
    }
  },
});

/**
 * compactChoice is the compact layout, with the date and the payee sharing a
 * line only if they fit side by side on every card. `side` is the width of
 * the card's right-hand column (amount and any action button).
 */
export const compactChoice = (
  w: ColumnWidths,
  fits: (needed: number) => boolean,
  side: number,
): CardLayoutChoice => {
  const { date = 0, payee = 0, total = 0 } = w;
  return {
    layout: 'compact',
    widths: { date, total },
    stackDate: !fits(date + CARD_GAP + payee + CARD_GAP + side),
  };
};

/**
 * accountWithMemo labels a posting by its account (shortened to its last
 * `segments` segments, 0 for the full name), followed by the posting's memo in
 * parentheses when it has one.
 */
export const accountWithMemo = (
  line: EnhancedExpenseLine,
  segments: number,
): string => {
  const account = shortenAccountName(line.account, segments);
  const memo = line.comment?.trim();
  return memo ? `${account} (${memo})` : account;
};

/** The "from" and "to" labels of a card, short and in full. */
export interface FromToLabels {
  from: string;
  to: string;
  // Every posting of the side, separated by ", ". The same as from/to for a
  // side with a single posting.
  fromAll: string;
  toAll: string;
}

/**
 * fromToLabels returns the "from" and "to" labels of a transaction's
 * postings (account names shortened as in accountWithMemo): "from" are the
 * outgoing postings (negative amounts), "to" the incoming ones. In the short
 * labels a side with several postings reads "Multiple", followed by those
 * postings' memos (if any) in parentheses, separated by "; ". Without a
 * negative amount the last posting is "from".
 */
export const fromToLabels = (
  lines: EnhancedExpenseLine[],
  segments: number,
): FromToLabels => {
  if (lines.length === 0) {
    return { from: '', to: '', fromAll: '', toAll: '' };
  }
  const outgoing = lines.filter((line) => line.amount < 0);
  const from = outgoing.length > 0 ? outgoing : lines.slice(-1);
  const to = lines.filter((line) => !from.includes(line));
  const label = (side: EnhancedExpenseLine[]): string => {
    if (side.length === 1) {
      return accountWithMemo(side[0], segments);
    }
    if (side.length === 0) {
      return '';
    }
    const memos = side
      .map((line) => line.comment?.trim())
      .filter((memo): memo is string => !!memo);
    return memos.length > 0 ? `Multiple (${memos.join('; ')})` : 'Multiple';
  };
  const all = (side: EnhancedExpenseLine[]): string =>
    side.map((line) => accountWithMemo(line, segments)).join(', ');
  return {
    from: label(from),
    to: label(to),
    fromAll: all(from),
    toAll: all(to),
  };
};

/**
 * AccountsText renders "from ➜ to" of a card. A side with several postings
 * lists all of them when they fit on the card's line (each line, in the
 * stacked compact layout) and reads "Multiple" otherwise. The card's layout is
 * chosen from the short labels, so the measuring copy (`measuring`) always
 * shows those. `prefix` goes in front of the accounts (the schedule of a
 * recurring card), `measureAs` names the measured column.
 */
export const AccountsText: React.FC<{
  labels: FromToLabels;
  inline: boolean;
  measuring?: boolean;
  prefix?: React.ReactNode;
  measureAs?: string;
}> = ({ labels, inline, measuring, prefix, measureAs }): JSX.Element => {
  const ref = React.useRef<HTMLSpanElement>(null);
  const expandable =
    !measuring &&
    (labels.fromAll !== labels.from || labels.toAll !== labels.to);
  // What the full labels did not fit for; tried again whenever the labels,
  // the layout or the card's width change.
  const tried = `${inline ? 'inline' : 'stacked'}\n${labels.fromAll}\n${
    labels.toAll
  }`;
  const [tooLongFor, setTooLongFor] = React.useState<string | null>(null);
  const full = expandable && tooLongFor !== tried;

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!full || !el) {
      return;
    }
    const overflows = (e: Element): boolean =>
      e.scrollWidth > e.clientWidth + 1;
    if (overflows(el) || Array.from(el.children).some(overflows)) {
      setTooLongFor(tried);
    }
  });

  React.useEffect(() => {
    const card = ref.current?.closest('.ledger-card');
    if (!expandable || !card || typeof ResizeObserver === 'undefined') {
      return;
    }
    let width = card.clientWidth;
    const observer = new ResizeObserver(() => {
      if (card.clientWidth !== width) {
        width = card.clientWidth;
        setTooLongFor(null);
      }
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [expandable]);

  return (
    <span
      ref={ref}
      className={`ledger-card-text ledger-card-accounts${
        inline ? ' is-inline' : ''
      }${full ? ' is-full' : ''}`}
      data-measure={measureAs}
    >
      {prefix}
      <span>{full ? labels.fromAll : labels.from} ➜</span>
      <span>{full ? labels.toAll : labels.to}</span>
    </span>
  );
};

/**
 * Subtle kind markers: the amount is tinted green (income), red (expense) or
 * muted (transfer). Future (not yet happened) transactions are greyed out.
 */
const kindColor = (kind: TransactionKind): string =>
  kind === 'income'
    ? 'color-mix(in srgb, var(--color-green, #2e9e5b) 55%, var(--text-normal))'
    : kind === 'expense'
      ? 'color-mix(in srgb, var(--color-red, #d2504b) 55%, var(--text-normal))'
      : 'var(--text-muted)';

export const kindLabel = (kind: TransactionKind): string =>
  kind === 'income' ? 'Income' : kind === 'expense' ? 'Expense' : 'Transfer';

/**
 * cardListStyles holds the styles shared by every card list. It is meant to be
 * interpolated into the list's styled root element.
 */
export const cardListStyles = `
  position: relative;
  /* Don't let the cards' unwrapped content set the list's minimum width.
     Otherwise, inside a flex parent (the desktop dashboard), a wide layout
     keeps the list from shrinking with the window, so the resize observer
     never sees it get narrower and the layout never steps down. */
  contain: inline-size;
  min-width: 0;

  .ledger-kind-income { --kind-color: ${kindColor('income')}; }
  .ledger-kind-expense { --kind-color: ${kindColor('expense')}; }
  .ledger-kind-transfer { --kind-color: ${kindColor('transfer')}; }
  .ledger-card-future { opacity: 0.45; font-style: italic; }

  /* Says why the list is empty. */
  > p {
    margin: 0;
  }

  .ledger-card {
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
    padding: 8px 10px;
    margin-bottom: var(--size-4-2);
    /* The whole card opens the edit form. */
    cursor: pointer;
  }

  /* Only devices with a real pointer get a hover highlight: on touch screens
     :hover sticks to the last tapped card after its edit form has closed. */
  @media (hover: hover) {
    .ledger-card:hover {
      background: var(--background-secondary);
    }
  }

  /* The card whose edit form is open: a title row (clicking it closes the
     form) takes the place of its summary, with the form below. */
  .ledger-card.is-editing {
    padding: 0;
    cursor: default;
    border-color: var(--interactive-accent);
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12);
  }

  @media (hover: hover) {
    .ledger-card.is-editing:hover {
      background: none;
    }
    .ledger-card-head:hover {
      background: var(--background-secondary);
    }
  }

  .ledger-card.is-editing.ledger-card-future {
    opacity: 1;
    font-style: normal;
  }

  .ledger-card-head {
    padding: 8px 10px;
    cursor: pointer;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .ledger-card-head:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  .ledger-card.is-editing > .ledger-card-head {
    display: flex;
    align-items: center;
    min-height: 25px;
  }

  .ledger-card-title {
    font-weight: bold;
  }

  .ledger-card:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 1px;
  }

  /* The right-hand side of a compact card: the amount, with any action
     button below it, vertically centered like the medium/tall layouts. */
  .ledger-card-side {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;
    gap: 8px;
  }

  .ledger-card-payee {
    display: flex;
    flex-wrap: wrap;
    /* Vertically center pills against the payee text. */
    align-items: center;
    gap: 4px;
    font-weight: bold;
    overflow-wrap: anywhere;
  }

  /* A little extra breathing room before the first pill (on top of the gap). */
  .ledger-card-payee-name {
    margin-right: 4px;
  }

  .ledger-card-date {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-muted);
    font-size: 0.85em;
    white-space: nowrap;
  }

  /* Secondary text: accounts, schedules and the like. */
  .ledger-card-text {
    color: var(--text-muted);
    font-size: 0.85em;
    overflow-wrap: anywhere;
  }

  .ledger-card-accounts {
    display: flex;
    flex-direction: column;
  }

  /* In the medium and wide layouts "from ➜ to" reads as one line. */
  .ledger-card-accounts.is-inline {
    flex-direction: row;
    flex-wrap: wrap;
    column-gap: 0.3em;
  }

  .ledger-card-total {
    white-space: nowrap;
    color: var(--kind-color);
  }

  .ledger-card-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
  }

  /* Medium and wide: a single horizontal row of pieces. The amount is pushed
     to the right edge, followed by the action buttons. */
  .ledger-card-row {
    display: flex;
    align-items: center;
    gap: ${CARD_GAP}px;
  }

  .ledger-card-row > * {
    flex-shrink: 0;
  }

  .ledger-card-row .ledger-card-date {
    width: var(--ledger-card-date-w, auto);
  }

  .ledger-card-row .ledger-card-payee,
  .ledger-card-row .ledger-card-text {
    flex-wrap: nowrap;
    overflow-wrap: normal;
    white-space: nowrap;
  }

  .ledger-card-row .ledger-card-total {
    margin-left: auto;
    text-align: right;
    min-width: var(--ledger-card-total-w, auto);
  }

  /* Medium: the left block (date + payee, with the details right below) is
     vertically centered against the amount and action buttons. */
  .ledger-card-row > .ledger-card-left {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  /* Reserve the height of a pill line (pill text is 0.75em at line-height
     1.6, plus 1px borders and 2px vertical margins; the recurring pill's icon
     is 19px), so cards with and without pills space the same. */
  .ledger-card-top {
    display: flex;
    align-items: center;
    gap: ${CARD_GAP}px;
    min-height: max(calc(1.2em + 6px), 25px);
  }

  .ledger-card-top > .ledger-card-date {
    flex-shrink: 0;
  }

  .ledger-card-top > .ledger-card-date {
    width: var(--ledger-card-date-w, auto);
  }

  /* Compact uses the same row/left/top structure as medium and tall, so the
     lines keep the same spacing when the layout changes. Only here may the
     text wrap, and "from ➜ to" goes on two lines. */
  &.ledger-card-layout-compact .ledger-card-payee,
  &.ledger-card-layout-compact .ledger-card-text {
    flex-wrap: wrap;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  /* All accounts of a side, tried on one line: it may shrink below its text,
     so AccountsText can tell that it does not fit and fall back to
     "Multiple". */
  .ledger-card-text.ledger-card-accounts.is-full,
  .ledger-card-text.ledger-card-accounts.is-full > span {
    flex-wrap: nowrap;
    white-space: nowrap;
    overflow-wrap: normal;
    flex-shrink: 1;
    min-width: 0;
  }

  /* Compact, when "date payee" doesn't fit on one line for every card: the
     payee goes below the date on all of them, keeping a full pill line's
     height so cards with and without pills match. */
  &.ledger-card-date-stacked .ledger-card-top {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    min-height: 0;
  }

  &.ledger-card-date-stacked .ledger-card-top > .ledger-card-payee {
    flex: none;
    width: 100%;
    min-height: max(calc(1.2em + 6px), 25px);
  }

  .ledger-card-top > .ledger-card-payee {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* Keep the details snug under the payee line. */
  .ledger-card-left > .ledger-card-text {
    line-height: 1.25;
  }

  /* Wide: the payee column gets the width of the longest payee so the
     following columns line up across cards. */
  &.ledger-card-layout-wide .ledger-card-row > .ledger-card-payee {
    width: var(--ledger-card-payee-w, auto);
  }

  .ledger-card-more {
    width: 100%;
    margin: 0;
  }

  /* Hidden layer holding an unwrapped copy of each visible row's pieces, used
     only to measure their natural widths. */
  .ledger-card-measure {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
  }

  .ledger-card-measure [data-measure] {
    display: inline-flex;
    flex-wrap: nowrap;
    flex-direction: row;
    width: max-content;
    white-space: nowrap;
    overflow-wrap: normal;
  }
`;

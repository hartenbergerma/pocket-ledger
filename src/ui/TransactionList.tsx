import { LedgerModifier } from '../file-interface';
import { isInitialBalancesTransaction, ledgerIsEmpty } from '../form-utils';
import {
  AccountTypeLookup,
  EnhancedExpenseLine,
  EnhancedTransaction,
  TransactionCache,
} from '../parser';
import { isRecurringInstance } from '../recurring';
import { ISettings } from '../settings';
import {
  addSearchToken,
  filterByAccount,
  filterByEndDate,
  filterBySearch,
  filterByStartDate,
  filterTransactions,
  formatDisplayDate,
  getTotal,
  getTransactionKind,
  getTransactionLink,
  getVisibleTransactionTags,
  isFutureTransaction,
  recurringInstanceId,
  recurringTagFor,
  sortTransactionsForDisplay,
} from '../transaction-utils';
import {
  CARD_GAP,
  cardEditProps,
  CardFormTitle,
  CardLayout,
  CardLayoutChoice,
  CardLayoutChooser,
  cardListProps,
  cardListStyles,
  compactChoice,
  fromToLabels,
  kindLabel,
  useCardLayout,
} from './CardList';
import { ChartSegment } from './chartInteraction';
import { InlineForm, NEW_KEY, useInlineEditor } from './InlineEditor';
import { LinkPill } from './Link';
import { RecurringPill } from './Recurring';
import { TagPill } from './Tag';
import type { Moment } from 'moment';
import React from 'react';
import styled from 'styled-components';

/**
 * SegmentBanner shows which chart segment the transaction list is currently
 * filtered to, along with a button to clear the selection and return to the
 * full date range.
 */
const SegmentBannerStyle = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;

  button {
    flex-shrink: 0;
  }
`;

const SegmentBanner: React.FC<{
  segment: ChartSegment;
  onClear: () => void;
}> = ({ segment, onClear }): JSX.Element => (
  <SegmentBannerStyle>
    <span>
      Showing transactions for <strong>{segment.label}</strong>
    </span>
    <button onClick={onClear}>Clear selection</button>
  </SegmentBannerStyle>
);

const TxListStyle = styled.div`
  ${cardListStyles}

  /* Wide: "from ➜ to" takes the remaining room between payee and amount. */
  &.ledger-card-layout-wide .ledger-card-row > .ledger-card-accounts {
    flex: 1 1 auto;
    min-width: 0;
  }
`;

/**
 * chooseTxLayout returns the roomiest layout in which the transaction columns
 * (date, payee, "from ➜ to", amount) stay aligned across all cards.
 */
const chooseTxLayout: CardLayoutChooser = (w, fits): CardLayoutChoice => {
  const { date = 0, payee = 0, accounts = 0, total = 0 } = w;
  if (fits(date + payee + accounts + total + 3 * CARD_GAP)) {
    return { layout: 'wide', widths: { date, payee, total } };
  }
  // Medium: the left block is as wide as the longer of its two lines.
  const left = Math.max(date + CARD_GAP + payee, accounts);
  if (fits(left + total + CARD_GAP)) {
    return { layout: 'medium', widths: { date, total } };
  }
  return compactChoice(w, fits, total);
};

interface TxParts {
  className: string;
  title: string;
  payee: JSX.Element;
  date: JSX.Element;
  accounts: (inline: boolean) => JSX.Element;
  total: JSX.Element;
}

/**
 * txParts builds the individual pieces of a transaction card, so the same
 * markup is used both for the visible card (in any layout) and for the hidden
 * measuring copy.
 */
const txParts = (
  tx: EnhancedTransaction,
  currencySymbol: string,
  settings: ISettings,
  accountType: AccountTypeLookup,
  onAddToken?: (token: string) => void,
  updater?: LedgerModifier,
): TxParts => {
  const nonCommentLines = tx.value.expenselines.filter(
    (line): line is EnhancedExpenseLine => 'account' in line,
  );
  const { from, to } = fromToLabels(
    nonCommentLines,
    settings.accountNameSegments,
  );
  const tags = getVisibleTransactionTags(tx);
  const link = getTransactionLink(tx);
  const kind = getTransactionKind(tx, accountType);

  return {
    className: `ledger-kind-${kind}${
      isFutureTransaction(tx) ? ' ledger-card-future' : ''
    }`,
    title: kindLabel(kind),
    payee: (
      <span className="ledger-card-payee" data-measure="payee">
        <span className="ledger-card-payee-name">{tx.value.payee}</span>
        {isRecurringInstance(tx) ? (
          <RecurringPill
            title="Generated from a recurring transaction"
            onClick={
              onAddToken
                ? () => {
                    const id = recurringInstanceId(tx);
                    onAddToken(id ? `#${recurringTagFor(id)}` : '#recurring');
                  }
                : undefined
            }
          />
        ) : null}
        {tags.map((tag) => (
          <TagPill
            key={tag}
            tag={tag}
            onClick={onAddToken ? () => onAddToken(`#${tag}`) : undefined}
          />
        ))}
        {link ? (
          <LinkPill
            path={link}
            missing={updater ? !updater.linkExists(link) : false}
            onClick={updater ? () => updater.openLink(link) : undefined}
          />
        ) : null}
      </span>
    ),
    date: (
      <span className="ledger-card-date" data-measure="date">
        {formatDisplayDate(tx.value.date)}
      </span>
    ),
    accounts: (inline: boolean) => (
      <span
        className={`ledger-card-text ledger-card-accounts${
          inline ? ' is-inline' : ''
        }`}
        data-measure="accounts"
      >
        <span>{from} ➜</span>
        <span>{to}</span>
      </span>
    ),
    total: (
      <span className="ledger-card-total" data-measure="total">
        {getTotal(tx, currencySymbol, accountType)}
      </span>
    ),
  };
};

const txKey = (tx: EnhancedTransaction): string =>
  `${tx.block.firstLine}-${tx.value.date}-${tx.value.payee}`;

export const TransactionList: React.FC<{
  currencySymbol: string;
  txCache: TransactionCache;
  updater: LedgerModifier;
  selectedAccounts: string[];
  // The search text, the only filter besides accounts and dates. The search
  // bar itself sits above the list in the dashboard; the pills on the cards
  // only ever add their tokens.
  search: string;
  onSearchChange: (value: string) => void;
  startDate: Moment;
  endDate: Moment;
  settings: ISettings;
  showFuture?: boolean;
  // How many transactions to show initially and per "Show more" press.
  pageSize?: number;
  segment?: ChartSegment | null;
  onClearSegment?: () => void;
  // Adds a transaction: the empty ledger's "Add initial balances" button.
  onAdd?: () => void;
}> = (props): JSX.Element => {
  const pageSize = props.pageSize ?? 10;
  const [visibleCount, setVisibleCount] = React.useState(pageSize);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);

  const start = props.segment ? props.segment.filterStart : props.startDate;
  const end = props.segment ? props.segment.filterEnd : props.endDate;
  // Future transactions are only shown for the unbounded "all time" range.
  const includeFuture = !!props.showFuture && !props.segment;

  const transactions = React.useMemo(() => {
    let filteredTransactions = filterTransactions(
      props.txCache.transactions,
      ...props.selectedAccounts.map((a) => filterByAccount(a)),
    );
    filteredTransactions = filterTransactions(
      filteredTransactions,
      filterByStartDate(start),
    );
    if (!includeFuture) {
      filteredTransactions = filterTransactions(
        filteredTransactions,
        filterByEndDate(end),
      );
    }
    filteredTransactions = filterTransactions(
      filteredTransactions,
      filterBySearch(props.search),
    );

    return sortTransactionsForDisplay(filteredTransactions);
  }, [
    props.txCache,
    props.selectedAccounts,
    props.search,
    start,
    end,
    includeFuture,
  ]);

  // Reset back to the first page whenever the filtered list changes (e.g. a
  // different date range, search or chart segment).
  React.useEffect(() => {
    setVisibleCount(pageSize);
  }, [transactions, pageSize]);

  const visible = React.useMemo(
    () => transactions.slice(0, visibleCount),
    [transactions, visibleCount],
  );

  const choice = useCardLayout(rootRef, measureRef, visible, chooseTxLayout);
  const editor = useInlineEditor();

  // With no transactions yet, the first one records the initial balances.
  const empty = ledgerIsEmpty(props.txCache);

  // A new transaction opens as a card at the top of the list, whatever the
  // filters show.
  const newCard =
    editor && editor.openKey === NEW_KEY ? (
      <div className="ledger-card is-editing ledger-card-new">
        <CardFormTitle
          title={empty ? 'Add initial balances' : 'Add transaction'}
          onClose={() => editor.request(null)}
        />
        <InlineForm
          editor={editor}
          updater={props.updater}
          txCache={props.txCache}
          settings={props.settings}
          operation="new"
          autoFocus
        />
      </div>
    ) : null;

  const banner =
    props.segment && props.onClearSegment ? (
      <SegmentBanner segment={props.segment} onClear={props.onClearSegment} />
    ) : null;

  if (empty) {
    return (
      <TxListStyle ref={rootRef}>
        {newCard ?? (
          <div className="ledger-empty-ledger">
            <div className="ledger-empty-ledger-title">No transactions yet</div>
            <p>
              Begin with the current balances of your accounts, such as bank
              accounts, savings, cash and credit cards.
            </p>
            {props.onAdd ? (
              <button type="button" className="mod-cta" onClick={props.onAdd}>
                Add initial balances
              </button>
            ) : null}
          </div>
        )}
      </TxListStyle>
    );
  }

  if (transactions.length === 0) {
    return (
      <TxListStyle ref={rootRef}>
        {banner}
        {newCard}
        <p>
          {props.search.trim() !== ''
            ? 'No matching transactions in the selected time period.'
            : 'No transactions in the selected time period.'}
        </p>
      </TxListStyle>
    );
  }

  return (
    <TxListStyle ref={rootRef} {...cardListProps(choice)}>
      {banner}
      {newCard}
      {visible.map((tx) => (
        <TransactionEntry
          key={txKey(tx)}
          tx={tx}
          currencySymbol={props.currencySymbol}
          updater={props.updater}
          txCache={props.txCache}
          settings={props.settings}
          layout={choice.layout}
          onAddToken={(token) =>
            props.onSearchChange(addSearchToken(props.search, token))
          }
        />
      ))}
      {transactions.length > visibleCount ? (
        <button
          className="ledger-card-more"
          onClick={() => setVisibleCount(visibleCount + pageSize)}
        >
          Show more
        </button>
      ) : null}
      <div className="ledger-card-measure" ref={measureRef} aria-hidden="true">
        {visible.map((tx) => {
          const parts = txParts(
            tx,
            props.currencySymbol,
            props.settings,
            props.txCache.accountType,
          );
          return (
            <div key={txKey(tx)} className={parts.className}>
              {parts.date}
              {parts.payee}
              {parts.accounts(true)}
              {parts.total}
            </div>
          );
        })}
      </div>
    </TxListStyle>
  );
};

export const TransactionEntry: React.FC<{
  tx: EnhancedTransaction;
  currencySymbol: string;
  updater: LedgerModifier;
  txCache: TransactionCache;
  settings: ISettings;
  layout?: CardLayout;
  onAddToken?: (token: string) => void;
}> = (props): JSX.Element => {
  const editor = useInlineEditor();
  const key = `tx:${txKey(props.tx)}`;

  // The card being edited shows a title row (clicking it closes the form)
  // with the form below.
  if (editor && editor.openKey === key) {
    return (
      <div className="ledger-card is-editing">
        <CardFormTitle
          title={
            isInitialBalancesTransaction(props.tx, props.txCache.accountType)
              ? 'Edit initial balances'
              : 'Edit transaction'
          }
          onClose={() => editor.request(null)}
        />
        <InlineForm
          editor={editor}
          updater={props.updater}
          txCache={props.txCache}
          settings={props.settings}
          operation="modify"
          tx={props.tx}
        />
      </div>
    );
  }

  const layout = props.layout ?? 'compact';
  const parts = txParts(
    props.tx,
    props.currencySymbol,
    props.settings,
    props.txCache.accountType,
    props.onAddToken,
    props.updater,
  );

  let body: JSX.Element;
  if (layout === 'wide') {
    body = (
      <div className="ledger-card-row">
        {parts.date}
        {parts.payee}
        {parts.accounts(true)}
        {parts.total}
      </div>
    );
  } else if (layout === 'medium') {
    body = (
      <div className="ledger-card-row">
        <div className="ledger-card-left">
          <div className="ledger-card-top">
            {parts.date}
            {parts.payee}
          </div>
          {parts.accounts(true)}
        </div>
        {parts.total}
      </div>
    );
  } else {
    body = (
      <div className="ledger-card-row">
        <div className="ledger-card-left">
          <div className="ledger-card-top">
            {parts.date}
            {parts.payee}
          </div>
          {parts.accounts(false)}
        </div>
        <div className="ledger-card-side">{parts.total}</div>
      </div>
    );
  }

  return (
    <div
      className={`ledger-card ${parts.className}`}
      title={parts.title}
      aria-label={`Edit ${props.tx.value.payee}`}
      {...cardEditProps(() =>
        editor
          ? editor.request(key)
          : props.updater.openExpenseModal('modify', props.tx),
      )}
    >
      {body}
    </div>
  );
};

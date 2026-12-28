import {
  LISTED_TYPES,
  ListedType,
  makeTypeTree,
  showsChange,
  sumAmounts,
} from '../account-list';
import {
  AccountSelection,
  countSelectedInside,
  isFiltered,
  listedAccounts,
  NET_WORTH_ONLY,
  selectionCount,
  toggleAccount,
  toggleNetWorth,
} from '../account-selection';
import {
  calcNetWorth,
  getNetWorthAccounts,
  makeAccountAmounts,
} from '../balance-utils';
import { DateRange, formatAmountDates } from '../date-utils';
import { roundCents } from '../generic-utils';
import type { TransactionCache } from '../parser';
import type { Node } from '../transaction-utils';
import { formatExactValue } from './chartInteraction';
import type { Moment } from 'moment';
import { Platform, setIcon } from 'obsidian';
import React from 'react';

// The styles are in styles.css (see "Account list").

const TYPE_ICON: Record<ListedType, string> = {
  asset: 'wallet',
  liability: 'credit-card',
  income: 'hand-coins',
  expense: 'shopping-cart',
  equity: 'scale',
};

/** Icon shows one of Obsidian's own icons. */
const Icon: React.FC<{ name: string }> = ({ name }): JSX.Element => {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    if (ref.current) setIcon(ref.current, name);
  }, [name]);
  return <span ref={ref} className="ledger-account-icon" aria-hidden="true" />;
};

/** ChevronIcon marks what can be expanded; it is turned while it is. */
export const ChevronIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/** Amount shows an amount with a real minus, and an amount of 0 dimmed. */
const Amount: React.FC<{ value: number; currencySymbol: string }> = ({
  value,
  currencySymbol,
}): JSX.Element => {
  const cents = roundCents(value);
  const text = formatExactValue(Math.abs(cents), currencySymbol);
  const classes = [
    'ledger-account-amount',
    cents === 0 ? 'is-zero' : '',
    // Too long for the large type of the net worth in a narrow list.
    text.length > 10 ? 'is-long' : '',
  ];
  return (
    <span className={classes.filter((c) => c).join(' ')}>
      {cents < 0 ? '−' : ''}
      {text}
    </span>
  );
};

/** Label is a name, with the days its amount counts below it. */
const Label: React.FC<{ name: string; dates?: string }> = ({
  name,
  dates,
}): JSX.Element => (
  <span className="ledger-account-label">
    {name}
    {dates ? (
      // Two dates may only be broken after the dash between them.
      <small>{dates.replace('-', '-\u200b')}</small>
    ) : null}
  </span>
);

interface TreeProps {
  node: Node;
  depth: number;
  selection: AccountSelection;
  setSelection: React.Dispatch<React.SetStateAction<AccountSelection>>;
  amounts: Map<string, number>;
  currencySymbol: string;
}

/** Tree shows an account and, while it is expanded, its subaccounts. */
const Tree: React.FC<TreeProps & { type?: ListedType; dates?: string }> = ({
  type,
  dates,
  ...props
}): JSX.Element => {
  const { node, depth, selection, setSelection } = props;
  // The top level starts expanded on desktop, but everything starts collapsed
  // on mobile to keep the initially visible list short.
  const [expanded, setExpanded] = React.useState(
    depth === 0 && !Platform.isMobile,
  );
  const subRows = node.subRows ?? [];
  const selected = selection.accounts.includes(node.id);
  // Selected accounts hidden by collapsing this one.
  const selectedInside = expanded ? 0 : countSelectedInside(selection, node);

  return (
    <>
      <div
        className={[
          'ledger-account-row',
          depth === 0 ? 'is-type' : '',
          selected ? 'is-selected' : '',
        ]
          .filter((c) => c)
          .join(' ')}
        style={
          depth > 1
            ? ({ '--ledger-account-depth': depth - 1 } as React.CSSProperties)
            : undefined
        }
      >
        <button
          type="button"
          className="ledger-account-name"
          aria-pressed={selected}
          // Any combination of accounts may be selected, including across
          // different categories.
          onClick={() => setSelection((s) => toggleAccount(s, node.id))}
        >
          {type ? <Icon name={TYPE_ICON[type]} /> : null}
          <Label name={node.account} dates={dates} />
          {selectedInside > 0 ? (
            <span
              className="ledger-account-badge"
              aria-label={`${selectedInside} selected inside`}
            >
              {selectedInside}
            </span>
          ) : null}
          <Amount
            value={props.amounts.get(node.id) ?? 0}
            currencySymbol={props.currencySymbol}
          />
        </button>
        {subRows.length > 0 ? (
          <button
            type="button"
            className="ledger-account-expander"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.account}`}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronIcon />
          </button>
        ) : null}
      </div>
      {expanded
        ? subRows.map((child) => (
            <Tree {...props} key={child.id} node={child} depth={depth + 1} />
          ))
        : null}
    </>
  );
};

/**
 * AccountsList lists the accounts by type, each type on its own card. Only the
 * assets and liabilities share one with the net worth, which is their sum.
 */
export const AccountsList: React.FC<{
  txCache: TransactionCache;
  selection: AccountSelection;
  setSelection: React.Dispatch<React.SetStateAction<AccountSelection>>;
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  dateRange: DateRange;
  startDate: Moment;
  endDate: Moment;
  currencySymbol: string;
  // Whether equity accounts are listed (see listedAccounts).
  showEquity: boolean;
}> = (props): JSX.Element => {
  const { txCache, selection, setSelection, currencySymbol } = props;

  const trees = React.useMemo(() => {
    const accounts = listedAccounts(txCache, selection, props.showEquity);
    return LISTED_TYPES.map((type) => ({
      type,
      nodes: makeTypeTree(accounts, type, txCache),
    }));
  }, [txCache, selection, props.showEquity]);

  const { amounts, netWorth } = React.useMemo(() => {
    const { balances, changes } = makeAccountAmounts(
      props.dailyAccountBalanceMap,
      props.startDate,
      props.endDate,
    );
    return {
      amounts: new Map(
        LISTED_TYPES.map((type) => [
          type,
          sumAmounts(showsChange(type) ? changes : balances, type, txCache),
        ]),
      ),
      netWorth: calcNetWorth(balances, getNetWorthAccounts(txCache)),
    };
  }, [props.dailyAccountBalanceMap, props.startDate, props.endDate, txCache]);

  const dates = formatAmountDates(
    props.dateRange,
    props.startDate,
    props.endDate,
    window.moment(),
  );

  const renderTrees = (listed: ListedType[]): JSX.Element[] =>
    trees
      .filter(({ type }) => listed.includes(type))
      .flatMap(({ type, nodes }) =>
        nodes.map((node) => (
          <Tree
            key={`${type} ${node.id}`}
            node={node}
            depth={0}
            type={type}
            // The net worth already names the day for its card.
            dates={
              showsChange(type)
                ? dates.change
                : type === 'equity'
                  ? dates.balance
                  : undefined
            }
            selection={selection}
            setSelection={setSelection}
            amounts={amounts.get(type) ?? new Map<string, number>()}
            currencySymbol={currencySymbol}
          />
        )),
      );

  const filtered = isFiltered(selection);

  return (
    <div className="ledger-account-list">
      {/* Desktop only: how many entries are selected, and the button to clear
          them. The line is always there, so the list does not move with the
          selection. On mobile the button that opens the list does this. */}
      {!Platform.isMobile ? (
        <div
          className={`ledger-selection-line${filtered ? ' is-filtered' : ''}`}
        >
          {filtered ? (
            <>
              <span>{selectionCount(selection)} selected</span>
              <button
                type="button"
                className="ledger-selection-clear"
                onClick={() => setSelection(NET_WORTH_ONLY)}
              >
                Clear
              </button>
            </>
          ) : (
            <span>Accounts</span>
          )}
        </div>
      ) : null}
      <div className="ledger-account-card">
        <div
          className={`ledger-account-row is-net-worth${
            selection.netWorth ? ' is-selected' : ''
          }`}
        >
          <button
            type="button"
            className="ledger-account-name"
            aria-pressed={selection.netWorth}
            onClick={() => setSelection(toggleNetWorth)}
          >
            <Icon name="trending-up" />
            <Label name="Net Worth" dates={dates.balance} />
            <Amount value={netWorth} currencySymbol={currencySymbol} />
          </button>
        </div>
        {renderTrees(['asset', 'liability'])}
      </div>
      {(['expense', 'income', 'equity'] as const).map((type) => {
        const rows = renderTrees([type]);
        return rows.length > 0 ? (
          <div key={type} className="ledger-account-card">
            {rows}
          </div>
        ) : null;
      })}
    </div>
  );
};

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
import { calcNetWorth, getNetWorthAccounts } from '../balance-utils';
import type { TransactionCache } from '../parser';
import {
  dealiasAccount,
  makeAccountTree,
  Node,
  sortAccountTree,
} from '../transaction-utils';
import { Platform } from 'obsidian';
import React from 'react';
import styled, { css } from 'styled-components';

const ListContainer = styled.div<{ mobile: boolean }>`
  ${(props) =>
    props.mobile &&
    css`
      margin-bottom: var(--size-4-2);

      /* Larger tap targets so accounts are easier to select on mobile. */
      .ledger-account-name {
        padding-top: 10px;
        padding-bottom: 10px;
      }

      /*
      Make the expand/collapse control a large, visually distinct button so it
      is easy to tell apart from selecting the account itself.
      */
      .ledger-account-expander,
      .ledger-account-expander-spacer {
        width: 38px;
      }

      .ledger-account-expander {
        margin-right: 6px;
        font-size: 1.4em;
        border-radius: var(--radius-s);
        background-color: var(--background-secondary);
      }

      .ledger-net-worth-icon {
        width: 38px;
        margin-right: 6px;
      }

      .ledger-net-worth-icon svg {
        width: 20px;
        height: 20px;
      }

      .ledger-account-name .ledger-account-badge {
        min-width: 20px;
        font-size: 13px;
        line-height: 20px;
      }
    `}
`;

/* The net worth can be selected like an account, but is not one: a line sets
   it apart from the accounts below. */
const NetWorthRow = styled.div`
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--background-modifier-border);
`;

/* Fills the place of the expand/collapse control, which net worth has none
   of. */
const NetWorthIcon = styled.span`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  color: var(--text-accent);

  svg {
    display: block;
    width: 13px;
    height: 13px;
  }
`;

/* Desktop only: how many entries are selected, and the button to clear them.
   The line is always there, so the list does not move with the selection. */
const SelectionLine = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 26px;
  margin-bottom: 6px;
  padding: 3px 6px 3px 10px;
  border-radius: var(--radius-s);
  color: var(--text-muted);
  font-size: var(--font-ui-small);

  &.is-filtered {
    color: var(--text-normal);
    background-color: color-mix(
      in srgb,
      var(--interactive-accent) 22%,
      transparent
    );
  }

  && button.ledger-selection-clear {
    height: 24px;
    margin: 0;
    padding: 0 6px;
    border: none;
    background: transparent;
    box-shadow: none;
    color: var(--text-accent);
    font-size: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  && button.ledger-selection-clear:hover {
    color: var(--text-accent-hover);
  }
`;

const TreeRow = styled.div`
  margin-right: 10px;
  display: flex;
  align-items: stretch;
`;

const AccountName = styled.span`
  flex-grow: 1;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 2px;
  padding: 1px 6px;
  border-radius: var(--radius-s);
  cursor: pointer;

  /*
  Prevent the account name text from being selected when dragging, which on
  mobile hijacks the touch gesture and breaks scrolling through the list.
  */
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    &:hover {
      background-color: var(--background-modifier-hover);
    }
  }

  /*
  Highlight the selected accounts prominently with the accent color so it is
  obvious which accounts are shown, on both desktop and mobile.
  */
  &.selected {
    background-color: var(--interactive-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }

  /*
  A collapsed category with selected accounts inside: a light tint and the
  number of them, clearly weaker than the category being selected itself.
  */
  &.has-selected-inside:not(.selected) {
    background-color: color-mix(
      in srgb,
      var(--interactive-accent) 22%,
      transparent
    );
  }

  /* The badge sits in the middle of the row, not on the line of the text. */
  .ledger-account-label {
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .ledger-account-badge {
    flex-shrink: 0;
    box-sizing: border-box;
    min-width: 17px;
    margin-left: 8px;
    padding: 0 5px;
    border-radius: var(--radius-s);
    background-color: var(--interactive-accent);
    color: var(--text-on-accent);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 17px;
    text-align: center;
  }

  &.selected .ledger-account-badge {
    background-color: var(--text-on-accent);
    color: var(--interactive-accent);
  }

  .ledger-account-balance {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  &.selected .ledger-account-balance {
    color: var(--text-on-accent);
    opacity: 0.85;
  }
`;

const Expander = styled.span`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  cursor: pointer;
  color: var(--text-muted);
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    &:hover {
      color: var(--text-normal);
    }
  }
`;

const ExpanderSpacer = styled.span`
  flex-shrink: 0;
  width: 15px;
`;

/**
 * useCurrentBalances aggregates the most recent balance for every account
 * (including the rolled-up balance of its sub-accounts) into a single lookup
 * keyed by the full dealiased account name.
 */
const useCurrentBalances = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
): Map<string, number> =>
  React.useMemo(() => {
    const aggregated = new Map<string, number>();
    const dates = [...dailyAccountBalanceMap.keys()];
    if (dates.length === 0) {
      return aggregated;
    }

    const latest = dailyAccountBalanceMap.get(dates[dates.length - 1]);
    if (!latest) {
      return aggregated;
    }

    latest.forEach((balance, account) => {
      // Add this balance to the account and each of its parents so that parent
      // accounts display the total of their children.
      let prefix = '';
      account.split(':').forEach((segment) => {
        prefix = prefix ? `${prefix}:${segment}` : segment;
        aggregated.set(prefix, (aggregated.get(prefix) || 0) + balance);
      });
    });

    return aggregated;
  }, [dailyAccountBalanceMap]);

/**
 * useCurrentNetWorth computes the most recent net worth (the sum of all asset
 * and liability account balances). Returns undefined when there are no asset or
 * liability accounts to total.
 */
const useCurrentNetWorth = (
  dailyAccountBalanceMap: Map<string, Map<string, number>>,
  txCache: TransactionCache,
): number | undefined =>
  React.useMemo(() => {
    const netWorthAccounts = getNetWorthAccounts(txCache);
    if (netWorthAccounts.size === 0) {
      return undefined;
    }

    const dates = [...dailyAccountBalanceMap.keys()];
    const latest =
      dates.length > 0
        ? dailyAccountBalanceMap.get(dates[dates.length - 1])
        : undefined;
    if (!latest) {
      return undefined;
    }

    return calcNetWorth(latest, netWorthAccounts);
  }, [dailyAccountBalanceMap, txCache]);

const Tree: React.FC<{
  data: Node;
  depth: number;
  selection: AccountSelection;
  setSelection: React.Dispatch<React.SetStateAction<AccountSelection>>;
  balances: Map<string, number>;
  currencySymbol: string;
}> = (props): JSX.Element => {
  const [expanded, setExpanded] = React.useState(props.data.expanded || false);
  const subRows = props.data.subRows;
  const hasChildren = subRows !== undefined && subRows.length > 0;

  const id = props.data.id;
  const selected = props.selection.accounts.includes(id);
  const balance = props.balances.get(id);
  // Selected accounts hidden by collapsing this one.
  const selectedInside =
    hasChildren && !expanded ? countSelectedInside(props.selection, id) : 0;
  const className = [
    'ledger-account-name',
    selected ? 'selected' : '',
    selectedInside > 0 ? 'has-selected-inside' : '',
  ]
    .filter((c) => c)
    .join(' ');

  return (
    <>
      <TreeRow style={{ paddingLeft: `${props.depth}rem` }}>
        {hasChildren ? (
          <Expander
            className="ledger-account-expander"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? '−' : '+'}
          </Expander>
        ) : (
          <ExpanderSpacer className="ledger-account-expander-spacer" />
        )}
        <AccountName
          className={className}
          // Any combination of accounts may be selected, including across
          // different categories.
          onClick={() => props.setSelection((s) => toggleAccount(s, id))}
        >
          <span className="ledger-account-label">
            {props.data.account}
            {selectedInside > 0 ? (
              <span
                className="ledger-account-badge"
                aria-label={`${selectedInside} selected inside`}
              >
                {selectedInside}
              </span>
            ) : null}
          </span>
          {balance !== undefined ? (
            <span className="ledger-account-balance">
              {props.currencySymbol}
              {balance.toFixed(2)}
            </span>
          ) : null}
        </AccountName>
      </TreeRow>
      {hasChildren && expanded && subRows
        ? subRows.map((child) => (
            <Tree
              data={child}
              key={child.id}
              depth={props.depth + 1}
              selection={props.selection}
              setSelection={props.setSelection}
              balances={props.balances}
              currencySymbol={props.currencySymbol}
            />
          ))
        : null}
    </>
  );
};

/** TrendIcon is the rising line that marks the net worth. */
const TrendIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 17 L9 10 L13 14 L22 6" />
    <path d="M16 6 L22 6 L22 12" />
  </svg>
);

export const AccountsList: React.FC<{
  txCache: TransactionCache;
  selection: AccountSelection;
  setSelection: React.Dispatch<React.SetStateAction<AccountSelection>>;
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  currencySymbol: string;
  // Whether equity accounts are listed (see listedAccounts).
  showEquity: boolean;
}> = (props): JSX.Element => {
  const data = React.useMemo(() => {
    const nodes: Node[] = [];
    listedAccounts(props.txCache, props.selection, props.showEquity).forEach(
      (account) => {
        makeAccountTree(nodes, dealiasAccount(account, props.txCache.aliases));
      },
    );
    sortAccountTree(nodes);

    // The top level starts expanded on desktop, but everything starts collapsed
    // on mobile to keep the initially visible list short.
    if (!Platform.isMobile) {
      nodes.forEach((node) => (node.expanded = true));
    }
    return nodes;
  }, [props.txCache, props.selection, props.showEquity]);

  const balances = useCurrentBalances(props.dailyAccountBalanceMap);
  const netWorth = useCurrentNetWorth(
    props.dailyAccountBalanceMap,
    props.txCache,
  );
  const filtered = isFiltered(props.selection);

  return (
    <ListContainer className="ledger-account-list" mobile={Platform.isMobile}>
      {/* On mobile the button that opens the list clears the selection. */}
      {!Platform.isMobile ? (
        <SelectionLine className={filtered ? 'is-filtered' : ''}>
          {filtered ? (
            <>
              <span>{selectionCount(props.selection)} selected</span>
              <button
                type="button"
                className="ledger-selection-clear"
                onClick={() => props.setSelection(NET_WORTH_ONLY)}
              >
                Clear
              </button>
            </>
          ) : (
            <span>Accounts</span>
          )}
        </SelectionLine>
      ) : null}
      <NetWorthRow>
        <TreeRow>
          <NetWorthIcon className="ledger-net-worth-icon">
            <TrendIcon />
          </NetWorthIcon>
          <AccountName
            className={`ledger-account-name${
              props.selection.netWorth ? ' selected' : ''
            }`}
            onClick={() => props.setSelection(toggleNetWorth)}
            title="Assets minus liabilities"
          >
            <span>Net Worth</span>
            {netWorth !== undefined ? (
              <span className="ledger-account-balance">
                {props.currencySymbol}
                {netWorth.toFixed(2)}
              </span>
            ) : null}
          </AccountName>
        </TreeRow>
      </NetWorthRow>
      {data.map((root) => (
        <Tree
          data={root}
          key={root.id}
          depth={0}
          selection={props.selection}
          setSelection={props.setSelection}
          balances={balances}
          currencySymbol={props.currencySymbol}
        />
      ))}
    </ListContainer>
  );
};

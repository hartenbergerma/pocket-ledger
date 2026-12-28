import {
  AccountSelection,
  isFiltered,
  NET_WORTH_ONLY,
  selectionCount,
} from '../account-selection';
import {
  makeDailyAccountBalanceChangeMap,
  makeDailyBalanceMap,
} from '../balance-utils';
import {
  chooseInterval,
  DateRange,
  formatDateRangeLabel,
  Interval,
  resolveDateRange,
} from '../date-utils';
import { LedgerModifier } from '../file-interface';
import { ledgerIsEmpty } from '../form-utils';
import type { TransactionCache } from '../parser';
import { ISettings } from '../settings';
import { toggleSearchToken, untypedAccounts } from '../transaction-utils';
import { AccountsList, ChevronIcon } from './AccountsList';
import { AccountVisualization } from './AccountVisualization';
import { IntervalChoice } from './ChartHeading';
import { ChartSegment } from './chartInteraction';
import { DateRangeSelector } from './DateRangeSelector';
import {
  InlineEditorProvider,
  LeaveGuard,
  NEW_KEY,
  useInlineEditor,
} from './InlineEditor';
import { NetWorthVisualization } from './NetWorthVisualization';
import { ParseErrors } from './ParseErrors';
import { RecurringList } from './RecurringList';
import { SectionHeading } from './SharedStyles';
import { TransactionList } from './TransactionList';
import { TransactionToolbar } from './TransactionToolbar';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

// On desktop the accounts list stands beside the page; the main column holds
// what the mobile dashboard shows. The list is as wide as its longest row and
// never wider, so that the amounts stay close to the names. It only gives way
// (names wrap) when the main column would get less than 400px, down to 248px.
// A single very long name wraps at 480px instead of widening the list further.
const Columns = styled.div`
  display: grid;
  grid-template-columns:
    fit-content(clamp(248px, 100% - 416px, 480px))
    minmax(0, 1fr);
  column-gap: 16px;
  align-items: start;
  /* Queried in styles.css (see "Account list"). */
  container: ledger-dashboard / inline-size;
`;

/**
 * ExampleBanner sits above the dashboard while the ledger file is the example,
 * with the button that replaces it with the user's own ledger.
 */
const ExampleBanner: React.FC<{ onStart: () => void }> = ({
  onStart,
}): JSX.Element => (
  <div className="ledger-example-banner">
    <p>
      This is an example ledger. Add, edit or delete transactions to see how
      Pocket Ledger works.
    </p>
    <button type="button" className="mod-cta" onClick={onStart}>
      Start your own ledger
    </button>
  </div>
);

/** hledger's manual on declaring account types, as the README links it. */
const ACCOUNT_TYPES_DOC = 'https://hledger.org/hledger.html#account-types';

/** How many accounts without a type the panel names. */
const UNTYPED_SHOWN = 5;

/**
 * UntypedAccountsPanel takes the dashboard's place while accounts in the
 * ledger file have no account type: without the types, the balances and the
 * type of each transaction cannot be worked out. It names the most used of
 * them and how to give them a type.
 */
const UntypedAccountsPanel: React.FC<{
  accounts: string[];
  onEditAsText?: () => void;
  onOpenSettings?: () => void;
}> = ({ accounts, onEditAsText, onOpenSettings }): JSX.Element => {
  const more = accounts.length - UNTYPED_SHOWN;
  return (
    <div className="ledger-untyped-panel" role="region">
      <h3>Accounts without a type</h3>
      <p>
        Some accounts in the ledger file have no account type. Pocket Ledger
        needs the type of every account to show your balances and to tell
        expenses, income and transfers apart.
      </p>
      <p>These accounts have no type:</p>
      <ul>
        {accounts.slice(0, UNTYPED_SHOWN).map((account) => (
          <li key={account}>
            <code>{account}</code>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="ledger-untyped-more">and {more} more</p> : null}
      <p>
        Set the <b>Account prefixes</b> in the settings to match their names, or
        declare their types in the ledger file (advanced, see{' '}
        <a
          className="external-link"
          href={ACCOUNT_TYPES_DOC}
          target="_blank"
          rel="noopener"
        >
          account types
        </a>
        ). The dashboard appears once every account has a type.
      </p>
      <div className="ledger-untyped-buttons">
        {onEditAsText ? (
          <button type="button" onClick={onEditAsText}>
            Edit as text
          </button>
        ) : null}
        {onOpenSettings ? (
          <button type="button" className="mod-cta" onClick={onOpenSettings}>
            Open settings
          </button>
        ) : null}
      </div>
    </div>
  );
};

/** ChartPlaceholder stands in for the chart while the ledger is empty. */
const ChartPlaceholder = (): JSX.Element => (
  <div className="ledger-chart-placeholder">Your chart appears here</div>
);

/**
 * TransactionsHeading names the days the transaction list covers: those of the
 * point or bar selected in the chart, or else the chosen time frame.
 */
const TransactionsHeading: React.FC<{
  // An empty ledger has no transactions whose days could be named.
  empty: boolean;
  segment: ChartSegment | null;
  dateRange: DateRange;
  startDate: Moment;
  endDate: Moment;
}> = ({ empty, segment, dateRange, startDate, endDate }): JSX.Element => (
  <SectionHeading>
    <h2>Transactions</h2>
    {empty ? null : (
      <i>
        {segment
          ? segment.label
          : formatDateRangeLabel(dateRange, startDate, endDate)}
      </i>
    )}
  </SectionHeading>
);

export const LedgerDashboard: React.FC<{
  settings: ISettings;
  txCache: TransactionCache;
  updater: LedgerModifier;
  registerLeaveGuard?: (guard: LeaveGuard | null) => void;
  // The example banner's button (see ExampleBanner).
  onStartOwnLedger?: () => void;
  // The buttons of the panel shown while accounts have no type (see
  // UntypedAccountsPanel).
  onEditAsText?: () => void;
  onOpenSettings?: () => void;
}> = (props): JSX.Element => {
  if (!props.txCache) {
    return <p>Loading...</p>;
  }
  const untyped = untypedAccounts(props.txCache);
  if (untyped.length > 0) {
    return (
      <UntypedAccountsPanel
        accounts={untyped}
        onEditAsText={props.onEditAsText}
        onOpenSettings={props.onOpenSettings}
      />
    );
  }
  const banner =
    props.txCache.isExample && props.onStartOwnLedger ? (
      <ExampleBanner onStart={props.onStartOwnLedger} />
    ) : null;

  // Cards open their edit form in place; the provider keeps one open at a
  // time across the transaction and recurring lists.
  return (
    <InlineEditorProvider
      updater={props.updater}
      registerLeaveGuard={props.registerLeaveGuard}
    >
      {banner}
      {Platform.isMobile ? (
        <MobileDashboard
          settings={props.settings}
          txCache={props.txCache}
          updater={props.updater}
        />
      ) : (
        <DesktopDashboard
          settings={props.settings}
          txCache={props.txCache}
          updater={props.updater}
        />
      )}
    </InlineEditorProvider>
  );
};

const useDailyAccountBalanceMap = (
  txCache: TransactionCache,
): Map<string, Map<string, number>> =>
  React.useMemo(() => {
    const changeMap = makeDailyAccountBalanceChangeMap(txCache.transactions);
    const balanceMap = makeDailyBalanceMap(
      txCache.accounts,
      changeMap,
      txCache.firstDate,
      window.moment(),
    );
    return balanceMap;
  }, [txCache]);

const useDateRange = (
  txCache: TransactionCache,
  initialRange: DateRange,
): {
  dateRange: DateRange;
  setDateRange: (range: DateRange) => void;
  customStartDate: Moment;
  customEndDate: Moment;
  setCustomDates: (start: Moment, end: Moment) => void;
  startDate: Moment;
  endDate: Moment;
  intervalChoice: IntervalChoice;
} => {
  const [dateRange, setRange] = React.useState<DateRange>(initialRange);
  // Another interval than the suggested one, until the time frame changes.
  const [chosen, setChosen] = React.useState<Interval | null>(null);
  // Whole days, like resolveDateRange produces: a time of day would shift the
  // first chart point off the plot edge.
  const [customStartDate, setCustomStartDate] = React.useState<Moment>(() =>
    window.moment().subtract(1, 'month').startOf('day'),
  );
  const [customEndDate, setCustomEndDate] = React.useState<Moment>(() =>
    window.moment().startOf('day'),
  );

  const setDateRange = React.useCallback((range: DateRange) => {
    setChosen(null);
    setRange(range);
  }, []);

  const setCustomDates = React.useCallback((start: Moment, end: Moment) => {
    setChosen(null);
    setCustomStartDate(start);
    setCustomEndDate(end);
    setRange('custom');
  }, []);

  const {
    startDate,
    endDate,
    interval: suggested,
  } = React.useMemo(() => {
    if (dateRange === 'custom') {
      return {
        startDate: customStartDate,
        endDate: customEndDate,
        interval: chooseInterval(customStartDate, customEndDate),
      };
    }
    return resolveDateRange(dateRange, txCache.firstDate);
  }, [dateRange, customStartDate, customEndDate, txCache]);

  return {
    dateRange,
    setDateRange,
    customStartDate,
    customEndDate,
    setCustomDates,
    startDate,
    endDate,
    intervalChoice: {
      interval: chosen ?? suggested,
      suggested,
      onChange: (interval) =>
        setChosen(interval === suggested ? null : interval),
    },
  };
};

/**
 * useSelectedSegment holds the selected bar or point of the chart. It is one of
 * the periods of that very chart, so it is dropped as soon as anything in
 * `scope` changes: a chart must never be drawn with the segment of another one.
 */
const useSelectedSegment = (
  ...scope: unknown[]
): [ChartSegment | null, (segment: ChartSegment | null) => void] => {
  const [selected, setSelected] = React.useState<{
    segment: ChartSegment;
    scope: unknown[];
  } | null>(null);
  const isCurrent = selected?.scope.every((value, i) => value === scope[i]);
  // Otherwise it would be back once the scope is the same again.
  React.useEffect(() => {
    if (!isCurrent) setSelected(null);
  }, [isCurrent]);
  return [
    selected && isCurrent ? selected.segment : null,
    (segment) => setSelected(segment && { segment, scope }),
  ];
};

const MobileStyles = styled.div`
  padding-bottom: 48px;

  /* The button and the list it opens are one area. While accounts are
     selected, the right part of the button clears them. */
  .ledger-mobile-accounts {
    box-sizing: border-box;
    margin: 0 0 var(--size-4-2);
    overflow: hidden;
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: var(--interactive-normal);
  }

  .ledger-mobile-accounts.is-filtered {
    border-color: var(--interactive-accent);
  }

  .ledger-mobile-account-toggle {
    display: flex;
    align-items: stretch;
  }

  /* The doubled selector outranks Obsidian's own mobile button styles. */
  && .ledger-mobile-account-toggle button {
    height: auto;
    min-height: 42px;
    margin: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-normal);
  }

  && .ledger-mobile-account-toggle button.ledger-mobile-account-open {
    flex: 1 1 0;
    justify-content: flex-start;
    gap: 8px;
    min-width: 0;
    padding: 0 14px;
  }

  .ledger-mobile-account-open svg {
    flex: none;
    width: 18px;
    height: 18px;
    color: var(--text-muted);
  }

  .ledger-mobile-account-open[aria-expanded='true'] svg {
    transform: rotate(90deg);
  }

  && .ledger-mobile-account-toggle button.ledger-mobile-account-clear {
    flex: none;
    padding: 0 16px;
    border-left: 1px solid
      color-mix(in srgb, var(--text-muted) 40%, transparent);
    color: var(--text-accent);
    font-weight: var(--font-semibold);
  }

  .ledger-mobile-accounts .ledger-account-list {
    padding: 0 6px 6px;
  }

  /* Inside of the area, the cards are its parts. */
  .ledger-mobile-accounts .ledger-account-card {
    margin-bottom: 6px;
    border-radius: var(--radius-s);
    background: var(--background-primary);
  }

  .ledger-mobile-accounts .ledger-account-card:last-child {
    margin-bottom: 0;
  }
`;

const MobileDashboard: React.FC<{
  settings: ISettings;
  txCache: TransactionCache;
  updater: LedgerModifier;
}> = (props): JSX.Element => {
  const dailyAccountBalanceMap = useDailyAccountBalanceMap(props.txCache);
  const editor = useInlineEditor();
  // The ledger button, and the empty ledger's "Add initial balances".
  const add = (): void =>
    editor ? editor.request(NEW_KEY) : props.updater.openExpenseModal('new');
  const {
    dateRange,
    setDateRange,
    customStartDate,
    customEndDate,
    setCustomDates,
    startDate,
    endDate,
    intervalChoice,
  } = useDateRange(props.txCache, 'month');
  const [selection, setSelection] =
    React.useState<AccountSelection>(NET_WORTH_ONLY);
  const [accountsExpanded, setAccountsExpanded] = React.useState(false);
  // The search text filters both the transaction and the recurring list.
  // Clicking a tag or recurring pill adds (or removes) its token.
  const [search, setSearch] = React.useState('');
  const toggleToken = (token: string): void =>
    setSearch((q) => toggleSearchToken(q, token));
  const [selectedSegment, setSelectedSegment] = useSelectedSegment(
    startDate,
    endDate,
    intervalChoice.interval,
    selection,
  );

  return (
    <MobileStyles>
      <DateRangeSelector
        range={dateRange}
        setRange={setDateRange}
        customStart={customStartDate}
        customEnd={customEndDate}
        onCustomDatesChange={setCustomDates}
      />

      <div
        className={`ledger-mobile-accounts${
          isFiltered(selection) ? ' is-filtered' : ''
        }`}
      >
        <div className="ledger-mobile-account-toggle">
          <button
            type="button"
            className="ledger-mobile-account-open"
            aria-expanded={accountsExpanded}
            onClick={() => setAccountsExpanded(!accountsExpanded)}
          >
            <ChevronIcon />
            Accounts
            {isFiltered(selection)
              ? ` (${selectionCount(selection)} selected)`
              : ''}
          </button>
          {isFiltered(selection) ? (
            <button
              type="button"
              className="ledger-mobile-account-clear"
              onClick={() => setSelection(NET_WORTH_ONLY)}
            >
              Clear
            </button>
          ) : null}
        </div>
        {accountsExpanded ? (
          <AccountsList
            txCache={props.txCache}
            selection={selection}
            setSelection={setSelection}
            dailyAccountBalanceMap={dailyAccountBalanceMap}
            dateRange={dateRange}
            startDate={startDate}
            endDate={endDate}
            currencySymbol={props.settings.currencySymbol}
            showEquity={props.settings.showEquityAccounts}
          />
        ) : null}
      </div>

      {props.txCache.parsingErrors.length > 0 ? (
        <ParseErrors txCache={props.txCache} />
      ) : null}

      {ledgerIsEmpty(props.txCache) ? (
        <ChartPlaceholder />
      ) : !isFiltered(selection) ? (
        <NetWorthVisualization
          dailyAccountBalanceMap={dailyAccountBalanceMap}
          startDate={startDate}
          endDate={endDate}
          intervalChoice={intervalChoice}
          txCache={props.txCache}
          currencySymbol={props.settings.currencySymbol}
          selectedSegment={selectedSegment}
          setSelectedSegment={setSelectedSegment}
        />
      ) : (
        <AccountVisualization
          dailyAccountBalanceMap={dailyAccountBalanceMap}
          txCache={props.txCache}
          selection={selection}
          startDate={startDate}
          endDate={endDate}
          intervalChoice={intervalChoice}
          currencySymbol={props.settings.currencySymbol}
          accountNameSegments={props.settings.accountNameSegments}
          selectedSegment={selectedSegment}
          setSelectedSegment={setSelectedSegment}
        />
      )}

      {/* Search and add sit above both lists: the search filters the
          recurring schedules too. */}
      <TransactionToolbar
        allTags={props.txCache.tags}
        search={search}
        onSearchChange={setSearch}
        onToggleToken={toggleToken}
        onAdd={add}
      />
      <TransactionsHeading
        empty={ledgerIsEmpty(props.txCache)}
        segment={selectedSegment}
        dateRange={dateRange}
        startDate={startDate}
        endDate={endDate}
      />
      <TransactionList
        currencySymbol={props.settings.currencySymbol}
        settings={props.settings}
        showFuture={dateRange === 'all'}
        onAdd={add}
        txCache={props.txCache}
        updater={props.updater}
        selectedAccounts={selection.accounts}
        search={search}
        onSearchChange={setSearch}
        startDate={startDate}
        endDate={endDate}
        segment={selectedSegment}
      />

      <RecurringList
        search={search}
        txCache={props.txCache}
        updater={props.updater}
        settings={props.settings}
        pageSize={5}
      />
    </MobileStyles>
  );
};

const DesktopDashboard: React.FC<{
  settings: ISettings;
  txCache: TransactionCache;
  updater: LedgerModifier;
}> = (props): JSX.Element => {
  const dailyAccountBalanceMap = useDailyAccountBalanceMap(props.txCache);
  const editor = useInlineEditor();
  // The ledger button, and the empty ledger's "Add initial balances".
  const add = (): void =>
    editor ? editor.request(NEW_KEY) : props.updater.openExpenseModal('new');
  const {
    dateRange,
    setDateRange,
    customStartDate,
    customEndDate,
    setCustomDates,
    startDate,
    endDate,
    intervalChoice,
  } = useDateRange(props.txCache, 'month');
  const [selection, setSelection] =
    React.useState<AccountSelection>(NET_WORTH_ONLY);
  // The search text filters both the transaction and the recurring list.
  // Clicking a tag or recurring pill adds (or removes) its token.
  const [search, setSearch] = React.useState('');
  const toggleToken = (token: string): void =>
    setSearch((q) => toggleSearchToken(q, token));
  const [selectedSegment, setSelectedSegment] = useSelectedSegment(
    startDate,
    endDate,
    intervalChoice.interval,
    selection,
  );

  // The accounts list is a side panel; everything else sits in the main
  // column in the same order as on mobile, starting with the time frame
  // buttons right above the chart.
  return (
    <>
      <Columns>
        <div>
          <AccountsList
            txCache={props.txCache}
            selection={selection}
            setSelection={setSelection}
            dailyAccountBalanceMap={dailyAccountBalanceMap}
            dateRange={dateRange}
            startDate={startDate}
            endDate={endDate}
            currencySymbol={props.settings.currencySymbol}
            showEquity={props.settings.showEquityAccounts}
          />
        </div>
        <div>
          <DateRangeSelector
            range={dateRange}
            setRange={setDateRange}
            customStart={customStartDate}
            customEnd={customEndDate}
            onCustomDatesChange={setCustomDates}
          />
          {props.txCache.parsingErrors.length > 0 ? (
            <ParseErrors txCache={props.txCache} />
          ) : null}
          {ledgerIsEmpty(props.txCache) ? (
            <ChartPlaceholder />
          ) : !isFiltered(selection) ? (
            <NetWorthVisualization
              dailyAccountBalanceMap={dailyAccountBalanceMap}
              startDate={startDate}
              endDate={endDate}
              intervalChoice={intervalChoice}
              txCache={props.txCache}
              currencySymbol={props.settings.currencySymbol}
              selectedSegment={selectedSegment}
              setSelectedSegment={setSelectedSegment}
            />
          ) : (
            <AccountVisualization
              dailyAccountBalanceMap={dailyAccountBalanceMap}
              txCache={props.txCache}
              selection={selection}
              startDate={startDate}
              endDate={endDate}
              intervalChoice={intervalChoice}
              currencySymbol={props.settings.currencySymbol}
              accountNameSegments={props.settings.accountNameSegments}
              selectedSegment={selectedSegment}
              setSelectedSegment={setSelectedSegment}
            />
          )}
          {/* Search and add sit above both lists: the search filters the
              recurring schedules too. */}
          <TransactionToolbar
            allTags={props.txCache.tags}
            search={search}
            onSearchChange={setSearch}
            onToggleToken={toggleToken}
            onAdd={add}
          />
          <TransactionsHeading
            empty={ledgerIsEmpty(props.txCache)}
            segment={selectedSegment}
            dateRange={dateRange}
            startDate={startDate}
            endDate={endDate}
          />
          <TransactionList
            currencySymbol={props.settings.currencySymbol}
            settings={props.settings}
            showFuture={dateRange === 'all'}
            onAdd={add}
            pageSize={20}
            txCache={props.txCache}
            updater={props.updater}
            selectedAccounts={selection.accounts}
            search={search}
            onSearchChange={setSearch}
            startDate={startDate}
            endDate={endDate}
            segment={selectedSegment}
          />
          <RecurringList
            search={search}
            txCache={props.txCache}
            updater={props.updater}
            settings={props.settings}
          />
        </div>
      </Columns>
    </>
  );
};

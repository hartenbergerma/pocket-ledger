import {
  makeDailyAccountBalanceChangeMap,
  makeDailyBalanceMap,
} from '../balance-utils';
import {
  chooseInterval,
  DateRange,
  Interval,
  resolveDateRange,
} from '../date-utils';
import { LedgerModifier } from '../file-interface';
import { ledgerIsEmpty } from '../form-utils';
import type { TransactionCache } from '../parser';
import { ISettings } from '../settings';
import { toggleSearchToken, untypedAccounts } from '../transaction-utils';
import { AccountsList } from './AccountsList';
import { AccountVisualization } from './AccountVisualization';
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
import { FlexContainer, FlexMainContent, FlexShrink } from './SharedStyles';
import { TransactionList } from './TransactionList';
import { TransactionToolbar } from './TransactionToolbar';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

// On desktop the accounts list is a panel of its own beside the page; the
// main column holds what the mobile dashboard shows.
const FlexSidebar = styled(FlexShrink)`
  flex-basis: 20%;
  align-self: flex-start;
  margin-right: 16px;
  padding: 8px 12px;
  border: 1px solid var(--background-modifier-border);
  border-radius: 6px;
  background: var(--background-secondary);
`;

const MainColumn = styled(FlexMainContent)`
  min-width: 0;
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
  interval: Interval;
} => {
  const [dateRange, setDateRange] = React.useState<DateRange>(initialRange);
  // Whole days, like resolveDateRange produces: a time of day would shift the
  // first chart point off the plot edge.
  const [customStartDate, setCustomStartDate] = React.useState<Moment>(() =>
    window.moment().subtract(1, 'month').startOf('day'),
  );
  const [customEndDate, setCustomEndDate] = React.useState<Moment>(() =>
    window.moment().startOf('day'),
  );

  const setCustomDates = React.useCallback((start: Moment, end: Moment) => {
    setCustomStartDate(start);
    setCustomEndDate(end);
    setDateRange('custom');
  }, []);

  const { startDate, endDate, interval } = React.useMemo(() => {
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
    interval,
  };
};

const MobileStyles = styled.div`
  padding-bottom: 48px;

  .ledger-mobile-account-toggle {
    width: 100%;
    text-align: left;
    margin: 8px 0;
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
    interval,
  } = useDateRange(props.txCache, 'month');
  const [selectedAccounts, setSelectedAccounts] = React.useState<string[]>([]);
  const [accountsExpanded, setAccountsExpanded] = React.useState(false);
  // The search text filters both the transaction and the recurring list.
  // Clicking a tag or recurring pill adds (or removes) its token.
  const [search, setSearch] = React.useState('');
  const toggleToken = (token: string): void =>
    setSearch((q) => toggleSearchToken(q, token));
  const [selectedSegment, setSelectedSegment] =
    React.useState<ChartSegment | null>(null);

  // A selected chart segment refers to a specific point/bar, so it stops being
  // meaningful once the date window (including live edits to a custom range) or
  // the set of accounts changes.
  React.useEffect(() => {
    setSelectedSegment(null);
  }, [dateRange, startDate, endDate, selectedAccounts]);

  return (
    <MobileStyles>
      <DateRangeSelector
        range={dateRange}
        setRange={setDateRange}
        customStart={customStartDate}
        customEnd={customEndDate}
        onCustomDatesChange={setCustomDates}
      />

      <button
        className="ledger-mobile-account-toggle"
        onClick={() => setAccountsExpanded(!accountsExpanded)}
      >
        {accountsExpanded ? '▾' : '▸'} Filter by account
        {selectedAccounts.length > 0
          ? ` (${selectedAccounts.length} selected)`
          : ''}
      </button>
      {accountsExpanded ? (
        <AccountsList
          txCache={props.txCache}
          selectedAccounts={selectedAccounts}
          setSelectedAccounts={setSelectedAccounts}
          dailyAccountBalanceMap={dailyAccountBalanceMap}
          currencySymbol={props.settings.currencySymbol}
        />
      ) : null}

      {props.txCache.parsingErrors.length > 0 ? (
        <ParseErrors txCache={props.txCache} />
      ) : null}

      {ledgerIsEmpty(props.txCache) ? (
        <ChartPlaceholder />
      ) : selectedAccounts.length === 0 ? (
        <NetWorthVisualization
          dailyAccountBalanceMap={dailyAccountBalanceMap}
          startDate={startDate}
          endDate={endDate}
          interval={interval}
          txCache={props.txCache}
          currencySymbol={props.settings.currencySymbol}
          selectedSegment={selectedSegment}
          setSelectedSegment={setSelectedSegment}
        />
      ) : (
        <AccountVisualization
          dailyAccountBalanceMap={dailyAccountBalanceMap}
          allAccounts={props.txCache.accounts}
          selectedAccounts={selectedAccounts}
          startDate={startDate}
          endDate={endDate}
          interval={interval}
          currencySymbol={props.settings.currencySymbol}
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
      <h2>Transactions</h2>
      <TransactionList
        currencySymbol={props.settings.currencySymbol}
        settings={props.settings}
        showFuture={dateRange === 'all'}
        onAdd={add}
        txCache={props.txCache}
        updater={props.updater}
        selectedAccounts={selectedAccounts}
        search={search}
        onSearchChange={setSearch}
        startDate={startDate}
        endDate={endDate}
        segment={selectedSegment}
        onClearSegment={() => setSelectedSegment(null)}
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
    interval,
  } = useDateRange(props.txCache, 'month');
  const [selectedAccounts, setSelectedAccounts] = React.useState<string[]>([]);
  // The search text filters both the transaction and the recurring list.
  // Clicking a tag or recurring pill adds (or removes) its token.
  const [search, setSearch] = React.useState('');
  const toggleToken = (token: string): void =>
    setSearch((q) => toggleSearchToken(q, token));
  const [selectedSegment, setSelectedSegment] =
    React.useState<ChartSegment | null>(null);

  // A selected chart segment refers to a specific point/bar, so it stops being
  // meaningful once the date window (including live edits to a custom range) or
  // the set of accounts changes.
  React.useEffect(() => {
    setSelectedSegment(null);
  }, [dateRange, startDate, endDate, selectedAccounts]);

  // The accounts list is a side panel; everything else sits in the main
  // column in the same order as on mobile, starting with the time frame
  // buttons right above the chart.
  return (
    <>
      <FlexContainer>
        <FlexSidebar>
          <AccountsList
            txCache={props.txCache}
            selectedAccounts={selectedAccounts}
            setSelectedAccounts={setSelectedAccounts}
            dailyAccountBalanceMap={dailyAccountBalanceMap}
            currencySymbol={props.settings.currencySymbol}
          />
        </FlexSidebar>
        <MainColumn>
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
          ) : selectedAccounts.length === 0 ? (
            <NetWorthVisualization
              dailyAccountBalanceMap={dailyAccountBalanceMap}
              startDate={startDate}
              endDate={endDate}
              interval={interval}
              txCache={props.txCache}
              currencySymbol={props.settings.currencySymbol}
              selectedSegment={selectedSegment}
              setSelectedSegment={setSelectedSegment}
            />
          ) : (
            <AccountVisualization
              dailyAccountBalanceMap={dailyAccountBalanceMap}
              allAccounts={props.txCache.accounts}
              selectedAccounts={selectedAccounts}
              startDate={startDate}
              endDate={endDate}
              interval={interval}
              currencySymbol={props.settings.currencySymbol}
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
          <h2>Transactions</h2>
          <TransactionList
            currencySymbol={props.settings.currencySymbol}
            settings={props.settings}
            showFuture={dateRange === 'all'}
            onAdd={add}
            pageSize={20}
            txCache={props.txCache}
            updater={props.updater}
            selectedAccounts={selectedAccounts}
            search={search}
            onSearchChange={setSearch}
            startDate={startDate}
            endDate={endDate}
            segment={selectedSegment}
            onClearSegment={() => setSelectedSegment(null)}
          />
          <RecurringList
            search={search}
            txCache={props.txCache}
            updater={props.updater}
            settings={props.settings}
          />
        </MainColumn>
      </FlexContainer>
    </>
  );
};

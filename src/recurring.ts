import { Error as LedgerError } from './error';
import { roundCents } from './generic-utils';
import { nextWorkday } from './holidays';
import { newLedgerParser } from './ledger-grammar';
import type {
  AccountTypeLookup,
  Commentline,
  EnhancedExpenseLine,
  EnhancedTransaction,
  Expenseline,
  FileBlock,
  Transaction,
} from './parser';
import {
  dealiasAccount,
  formatComment,
  formatExpenseLines,
  getMemoFromComment,
  getTagsFromComment,
  getTotalAsNum,
  kindFromAccounts,
  recurringInstanceId as instanceScheduleId,
  recurringTagFor,
} from './transaction-utils';
import type { Moment } from 'moment';

/**
 * A RecurringTransaction is a scheduled template that produces real
 * transactions on a recurring basis. It is stored in the ledger file using
 * Ledger's periodic-transaction syntax (a `~` block) with the schedule state
 * held in a trailing metadata comment.
 *
 * Example serialized form (the period expression is hledger-compatible; the
 * full schedule lives in the metadata comment so it round-trips exactly):
 *
 *   ~ every 15th day of month    Rent    ; recur:a1b2c3 next:2026-07-15 int:1 unit:month dom:15 workday:yes
 *       Expenses:Rent    $1500.00
 *       Assets:Checking
 */
export interface RecurringTransaction {
  /** A stable identifier used to reference this schedule and mark its instances. */
  id: string;

  /** The schedule repeats every `intervalCount` units. */
  intervalCount: number;
  unit: 'week' | 'month';

  /** Anchor weekday (0=Sunday .. 6=Saturday) when `unit` is 'week'. */
  weekday?: number;
  /** Anchor day of the month (1-31) when `unit` is 'month'. */
  dayOfMonth?: number;

  /** The nominal (unadjusted) date of the next occurrence, as YYYY-MM-DD. */
  nextDate: string;
  /** Optional inclusive end date (YYYY-MM-DD); occurrences after it are skipped. */
  endDate?: string;

  /**
   * When true, an occurrence that lands on a weekend or public holiday is moved
   * forward to the next working day (see the holiday country setting).
   */
  adjustToWorkday: boolean;

  payee: string;
  /** Transaction-level comment carrying the memo and tag(s), e.g. `rent #housing`. */
  comment?: string;
  expenselines: (EnhancedExpenseLine | Commentline)[];

  /**
   * block locates this recurring transaction's `~` block within the ledger file
   * so it can be edited or removed in place. It is absent for a transaction
   * being created in the form (which has not yet been written to the file).
   */
  block?: FileBlock;
}

const weekdayNames = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

/**
 * makeRecurId returns a short, reasonably-unique identifier for a new recurring
 * transaction.
 */
export const makeRecurId = (): string =>
  Math.random().toString(36).slice(2, 8) +
  Math.random().toString(36).slice(2, 4);

// --- Period expression -----------------------------------------------------

const ordinal = (n: number): string => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/**
 * formatPeriodExpression renders the schedule of a recurring transaction as an
 * hledger-compatible period expression for the `~` line, e.g. `every monday`,
 * `every 2 weeks`, `every 15th day of month`, or `every 2 months`.
 *
 * hledger has no period expression that combines a multi-unit interval with a
 * weekday or day-of-month (there is no "every 2 weeks on monday"), so for an
 * interval greater than one only the interval is expressed here. The complete
 * schedule is always preserved in the transaction's metadata comment (see
 * formatMetadata), which is what the plugin reads back; the period expression
 * exists so the file remains valid hledger (e.g. passes `hledger check -s`).
 */
export const formatPeriodExpression = (rt: RecurringTransaction): string => {
  if (rt.unit === 'week') {
    return rt.intervalCount === 1
      ? `every ${weekdayNames[rt.weekday ?? 1]}`
      : `every ${rt.intervalCount} weeks`;
  }
  return rt.intervalCount === 1
    ? `every ${ordinal(rt.dayOfMonth ?? 1)} day of month`
    : `every ${rt.intervalCount} months`;
};

interface ParsedPeriod {
  intervalCount: number;
  unit: 'week' | 'month';
  weekday?: number;
  dayOfMonth?: number;
}

/**
 * SchedulePattern captures just the recurrence pattern fields that determine
 * when a schedule's occurrences land (its rhythm), independent of the schedule's
 * current next-date state, payee or postings.
 */
export interface SchedulePattern {
  intervalCount: number;
  unit: 'week' | 'month';
  weekday?: number;
  dayOfMonth?: number;
}

/**
 * schedulePatternChanged returns true when two schedule patterns differ in a way
 * that moves the occurrences: a different interval, unit, or the relevant anchor
 * (weekday for weekly schedules, day-of-month for monthly ones). It is used to
 * decide whether editing a recurrence should recompute the schedule's next date.
 */
export const schedulePatternChanged = (
  a: SchedulePattern,
  b: SchedulePattern,
): boolean => {
  if (a.intervalCount !== b.intervalCount || a.unit !== b.unit) {
    return true;
  }
  return b.unit === 'week'
    ? (a.weekday ?? 1) !== (b.weekday ?? 1)
    : (a.dayOfMonth ?? 1) !== (b.dayOfMonth ?? 1);
};

// --- Schedule math ---------------------------------------------------------

/**
 * firstOccurrenceOnOrAfter returns the first nominal occurrence date (YYYY-MM-DD)
 * of the schedule that is on or after the provided start date.
 */
export const firstOccurrenceOnOrAfter = (
  startISO: string,
  period: ParsedPeriod,
): string => {
  const m = window.moment(startISO, 'YYYY-MM-DD');
  if (period.unit === 'week') {
    const delta = ((period.weekday ?? 1) - m.day() + 7) % 7;
    return m.add(delta, 'days').format('YYYY-MM-DD');
  }
  const day = Math.min(period.dayOfMonth ?? 1, m.daysInMonth());
  if (m.date() <= day) {
    return m.date(day).format('YYYY-MM-DD');
  }
  m.add(1, 'month');
  return m
    .date(Math.min(period.dayOfMonth ?? 1, m.daysInMonth()))
    .format('YYYY-MM-DD');
};

/**
 * previousOccurrenceBefore returns the last nominal occurrence date
 * (YYYY-MM-DD) of the schedule that is strictly before the provided date.
 */
export const previousOccurrenceBefore = (
  iso: string,
  period: SchedulePattern,
): string => {
  const m = window.moment(iso, 'YYYY-MM-DD');
  if (period.unit === 'week') {
    const back = (m.day() - (period.weekday ?? 1) + 7) % 7 || 7;
    return m.subtract(back, 'days').format('YYYY-MM-DD');
  }
  const anchorIn = (month: Moment): string =>
    month
      .date(Math.min(period.dayOfMonth ?? 1, month.daysInMonth()))
      .format('YYYY-MM-DD');
  const sameMonth = anchorIn(m.clone());
  return sameMonth < iso
    ? sameMonth
    : anchorIn(m.clone().date(1).subtract(1, 'month'));
};

const daysBetween = (a: string, b: string): number =>
  Math.abs(
    window.moment(a, 'YYYY-MM-DD').diff(window.moment(b, 'YYYY-MM-DD'), 'days'),
  );

/**
 * rescheduleNextDate returns the next date of a schedule whose pattern was just
 * changed (a different day of the month, weekday, unit or interval).
 *
 * The next occurrence moves to the date on the new pattern that is closest to
 * the current next date `refISO` (ties go to the later date), so switching the
 * pattern back and forth never drifts a whole cycle. It is kept after:
 *
 *  - the last transaction already booked from this schedule (`lastInstanceISO`),
 *    so that occurrence is not offered again, and
 *  - today, unless the current next date is itself already in the past — an
 *    upcoming occurrence is never moved into the past, while an overdue one may
 *    stay overdue.
 */
export const rescheduleNextDate = (
  refISO: string,
  period: SchedulePattern,
  options: { todayISO: string; lastInstanceISO?: string },
): string => {
  let lowerBound = refISO < options.todayISO ? refISO : options.todayISO;
  if (options.lastInstanceISO) {
    const dayAfter = window
      .moment(options.lastInstanceISO, 'YYYY-MM-DD')
      .add(1, 'day')
      .format('YYYY-MM-DD');
    if (dayAfter > lowerBound) {
      lowerBound = dayAfter;
    }
  }
  const candidates = [
    firstOccurrenceOnOrAfter(refISO, period),
    previousOccurrenceBefore(refISO, period),
  ].filter((c) => c >= lowerBound);
  if (candidates.length === 0) {
    return firstOccurrenceOnOrAfter(lowerBound, period);
  }
  // The later candidate comes first, so it wins a tie.
  return candidates.reduce((best, c) =>
    daysBetween(c, refISO) < daysBetween(best, refISO) ? c : best,
  );
};

/**
 * lastInstanceDate returns the date (YYYY-MM-DD) of the latest transaction
 * booked from the schedule with the provided id, or undefined when there is
 * none. `exclude` skips one transaction, e.g. the one currently being edited.
 */
export const lastInstanceDate = (
  transactions: EnhancedTransaction[],
  scheduleId: string,
  exclude?: EnhancedTransaction,
): string | undefined =>
  transactions.reduce<string | undefined>((latest, tx) => {
    const excluded =
      tx === exclude ||
      (exclude !== undefined &&
        exclude.block.firstLine >= 0 &&
        tx.block.firstLine === exclude.block.firstLine);
    if (excluded || instanceScheduleId(tx) !== scheduleId) {
      return latest;
    }
    const date = window.moment(tx.value.date).format('YYYY-MM-DD');
    return !latest || date > latest ? date : latest;
  }, undefined);

/**
 * isOnAnchor returns true when the schedule's current nextDate falls on its
 * regular anchor (the configured weekday for a weekly schedule, or day of the
 * month for a monthly one). It is false when nextDate has been moved to a
 * one-off, off-schedule date — for example because the user edited it to a
 * specific next occurrence.
 */
export const isOnAnchor = (rt: RecurringTransaction): boolean => {
  const m = window.moment(rt.nextDate, 'YYYY-MM-DD');
  if (rt.unit === 'week') {
    return m.day() === (rt.weekday ?? 1);
  }
  return m.date() === Math.min(rt.dayOfMonth ?? m.date(), m.daysInMonth());
};

/**
 * nextNominalDate advances the schedule by one interval from its current
 * nextDate, returning the new nominal date (YYYY-MM-DD).
 *
 * When nextDate is on the schedule's regular anchor this simply steps forward
 * one interval. When nextDate has been moved to a one-off, off-schedule date
 * (e.g. the user set the next occurrence to a specific day), the schedule
 * resumes from the first regular occurrence strictly after that date, so the
 * override only affects the single occurrence and the rhythm is preserved.
 */
export const nextNominalDate = (rt: RecurringTransaction): string => {
  if (!isOnAnchor(rt)) {
    const dayAfter = window
      .moment(rt.nextDate, 'YYYY-MM-DD')
      .add(1, 'day')
      .format('YYYY-MM-DD');
    return firstOccurrenceOnOrAfter(dayAfter, {
      intervalCount: rt.intervalCount,
      unit: rt.unit,
      weekday: rt.weekday,
      dayOfMonth: rt.dayOfMonth,
    });
  }
  const m = window.moment(rt.nextDate, 'YYYY-MM-DD');
  if (rt.unit === 'week') {
    return m.add(rt.intervalCount, 'weeks').format('YYYY-MM-DD');
  }
  m.add(rt.intervalCount, 'months');
  const day = Math.min(rt.dayOfMonth ?? m.date(), m.daysInMonth());
  return m.date(day).format('YYYY-MM-DD');
};

/**
 * effectiveDueDate returns the date a recurring transaction is actually due
 * (YYYY-MM-DD). It is the nominal nextDate, optionally pushed forward onto the
 * next working day for the provided country.
 */
export const effectiveDueDate = (
  rt: RecurringTransaction,
  countryCode: string,
): string =>
  rt.adjustToWorkday ? nextWorkday(rt.nextDate, countryCode) : rt.nextDate;

/**
 * isDue returns true when the recurring transaction's next occurrence is due on
 * or before `todayISO` and has not passed its end date.
 */
export const isDue = (
  rt: RecurringTransaction,
  todayISO: string,
  countryCode: string,
): boolean => {
  if (rt.endDate && rt.nextDate > rt.endDate) {
    return false;
  }
  return effectiveDueDate(rt, countryCode) <= todayISO;
};

/**
 * advanceSchedule returns a copy of the recurring transaction advanced to its
 * next occurrence. Used both to skip an occurrence and after one is accepted.
 */
export const advanceSchedule = (
  rt: RecurringTransaction,
): RecurringTransaction => ({ ...rt, nextDate: nextNominalDate(rt) });

// The average number of weeks in a month, using the mean calendar year of
// 365.25 days: 365.25 / 7 / 12 ≈ 4.348 weeks per month. Used to average weekly
// schedules onto a monthly figure.
const WEEKS_PER_MONTH = 365.25 / 7 / 12;

/**
 * monthlyOccurrenceRate returns how many times, on average, a recurring
 * transaction occurs per month. A monthly schedule with interval N is 1/N per
 * month (so every 4 months is 0.25); a weekly schedule with interval N is
 * ~4.348/N per month (so bi-weekly is ~2.174).
 */
export const monthlyOccurrenceRate = (rt: RecurringTransaction): number =>
  rt.unit === 'week'
    ? WEEKS_PER_MONTH / rt.intervalCount
    : 1 / rt.intervalCount;

/**
 * recurringTransactionKind classifies a recurring transaction as income or an
 * expense by the type of its accounts (see TransactionCache.accountType). A
 * transaction that posts to an income account is treated as income; one that
 * posts to an expense account is treated as an expense. Anything else (e.g. a
 * transfer between asset accounts) is 'other' and excluded from the averages.
 */
export const recurringTransactionKind = (
  rt: RecurringTransaction,
  accountType: AccountTypeLookup,
): 'income' | 'expense' | 'other' => {
  const accounts = rt.expenselines
    .filter((line): line is EnhancedExpenseLine => 'account' in line)
    .map((line) => line.dealiasedAccount);
  const kind = kindFromAccounts(accounts, accountType);
  return kind === 'transfer' ? 'other' : kind;
};

export interface MonthlyRecurringTotals {
  /** Average monthly total of the recurring expenses. */
  expenses: number;
  /** Average monthly total of the recurring income. */
  income: number;
}

/**
 * averageMonthlyRecurringTotals returns the average monthly expense and income
 * totals across all provided recurring transactions. Each transaction's amount
 * is weighted by how often it occurs per month (see monthlyOccurrenceRate) and
 * bucketed into expenses or income by its account type (see
 * recurringTransactionKind). Schedules whose end date has already passed are
 * excluded.
 */
export const averageMonthlyRecurringTotals = (
  rts: RecurringTransaction[],
  accountType: AccountTypeLookup,
): MonthlyRecurringTotals =>
  rts.reduce<MonthlyRecurringTotals>(
    (totals, rt) => {
      if (rt.endDate && rt.nextDate > rt.endDate) {
        return totals;
      }
      const kind = recurringTransactionKind(rt, accountType);
      if (kind === 'other') {
        return totals;
      }
      const amount = getTotalAsNum(materializeTransaction(rt, rt.nextDate));
      const monthly = monthlyOccurrenceRate(rt) * amount;
      return kind === 'income'
        ? { ...totals, income: totals.income + monthly }
        : { ...totals, expenses: totals.expenses + monthly };
    },
    { expenses: 0, income: 0 },
  );

/**
 * materializeTransaction builds the concrete transaction for an occurrence of a
 * recurring transaction on the provided date (YYYY-MM-DD). The resulting
 * transaction carries a `#recurring-<id>` tag alongside the schedule's own tags
 * so it can be recognized and filtered in the transaction list.
 */
export const materializeTransaction = (
  rt: RecurringTransaction,
  date: string,
): EnhancedTransaction => {
  const tags = getTagsFromComment(rt.comment);
  const memo = getMemoFromComment(rt.comment);
  const tag = recurringTagFor(rt.id);
  const allTags = tags.includes(tag) ? tags : [...tags, tag];
  return {
    type: 'tx',
    blockLine: -1,
    block: { firstLine: -1, lastLine: -1, block: '' },
    value: {
      // The date is used verbatim. Callers pass an ISO date (YYYY-MM-DD), the
      // format the plugin writes throughout.
      date,
      payee: rt.payee,
      comment: formatComment(memo, allTags),
      expenselines: rt.expenselines,
    },
  };
};

// Recognizing recurring instances is shared with the rest of the app via
// transaction-utils so it stays in the tag stream.
export { isRecurringInstance, recurringInstanceId } from './transaction-utils';

// --- Serialization ---------------------------------------------------------

const formatMetadata = (rt: RecurringTransaction): string => {
  // The full schedule is stored here (not just in the period expression) so it
  // round-trips exactly even when hledger's period expression cannot represent
  // it, e.g. "every 2 weeks on monday".
  const schedule =
    rt.unit === 'week'
      ? `int:${rt.intervalCount} unit:week dow:${rt.weekday ?? 1}`
      : `int:${rt.intervalCount} unit:month dom:${rt.dayOfMonth ?? 1}`;
  const machine =
    `recur:${rt.id} next:${rt.nextDate} ${schedule} ` +
    `workday:${rt.adjustToWorkday ? 'yes' : 'no'}` +
    (rt.endDate ? ` end:${rt.endDate}` : '');
  return rt.comment ? `${rt.comment} ;; ${machine}` : machine;
};

/**
 * formatRecurringTransaction renders a single recurring transaction as its
 * Ledger periodic-transaction block.
 */
export const formatRecurringTransaction = (
  rt: RecurringTransaction,
  currencySymbol: string,
): string => {
  const header = `~ ${formatPeriodExpression(rt)}    ${
    rt.payee
  }    ; ${formatMetadata(rt)}`;
  const postings = formatExpenseLines(rt.expenselines, currencySymbol);
  return `${header}\n${postings}`;
};

// --- Parsing ---------------------------------------------------------------

/**
 * isRecurringBlock returns true when a block of text (as produced by the
 * parser's block splitter) is a recurring transaction, i.e. its first
 * non-empty line begins with `~`. This lets recurring transactions be placed
 * anywhere in the file, as in hledger.
 */
export const isRecurringBlock = (blockText: string): boolean => {
  for (const line of blockText.split('\n')) {
    if (line.trim() !== '') {
      return line.trimStart().startsWith('~');
    }
  }
  return false;
};

interface ParsedMetadata {
  id?: string;
  next?: string;
  workday: boolean;
  end?: string;
  comment?: string;
  intervalCount?: number;
  unit?: 'week' | 'month';
  weekday?: number;
  dayOfMonth?: number;
}

const parseMetadata = (raw: string): ParsedMetadata => {
  let comment: string | undefined;
  let machine = raw;
  const sep = raw.indexOf(';;');
  if (sep >= 0) {
    comment = raw.slice(0, sep).trim() || undefined;
    machine = raw.slice(sep + 2);
  }
  const id = /(?:^|\s)recur:(\S+)/.exec(machine)?.[1];
  const next = /(?:^|\s)next:(\S+)/.exec(machine)?.[1];
  const end = /(?:^|\s)end:(\S+)/.exec(machine)?.[1];
  const workday = /(?:^|\s)workday:yes/.test(machine);
  const intervalRaw = /(?:^|\s)int:(\d+)/.exec(machine)?.[1];
  const unit = /(?:^|\s)unit:(week|month)/.exec(machine)?.[1] as
    'week' | 'month' | undefined;
  const dowRaw = /(?:^|\s)dow:(\d+)/.exec(machine)?.[1];
  const domRaw = /(?:^|\s)dom:(\d+)/.exec(machine)?.[1];
  return {
    id,
    next,
    end,
    workday,
    comment,
    intervalCount: intervalRaw ? parseInt(intervalRaw, 10) : undefined,
    unit,
    weekday: dowRaw ? parseInt(dowRaw, 10) : undefined,
    dayOfMonth: domRaw ? parseInt(domRaw, 10) : undefined,
  };
};

/**
 * fillMissingPostingAmount fills the single posting that is missing an amount,
 * so the postings balance to zero. Mirrors how the parser handles regular
 * transactions, but is kept local to avoid a module dependency cycle.
 */
const fillMissingPostingAmount = (
  lines: (Expenseline | Commentline)[],
): void => {
  const accountLines = lines.filter((l): l is Expenseline => 'account' in l);
  const missing = accountLines.filter((l) => l.amount === undefined);
  if (missing.length !== 1) {
    return;
  }
  const sum = accountLines.reduce(
    (acc, l) => (l.amount !== undefined ? acc + l.amount : acc),
    0,
  );
  const currency = accountLines.find((l) => l.currency)?.currency;
  missing[0].amount = roundCents(-sum);
  if (currency && !missing[0].currency) {
    missing[0].currency = currency;
  }
};

/**
 * parsePostings parses the posting lines of a recurring block by reusing the
 * Ledger grammar with a synthetic transaction header, then dealiases the
 * accounts.
 */
const parsePostings = (
  postingLines: string[],
  aliases: Map<string, string>,
): (EnhancedExpenseLine | Commentline)[] => {
  const synthetic = `2000-01-01 recurring\n${postingLines.join('\n')}`;
  const results = newLedgerParser().feed(synthetic).finish() as Transaction[][];
  if (results.length !== 1) {
    throw new Error('Ambiguous recurring transaction postings');
  }
  const tx = results[0][0];
  const rawLines = tx.value.expenselines;
  fillMissingPostingAmount(rawLines);
  return rawLines.map((line): EnhancedExpenseLine | Commentline => {
    if (!('account' in line)) {
      return line;
    }
    return {
      account: line.account,
      dealiasedAccount: dealiasAccount(line.account, aliases),
      amount: line.amount || 0,
      currency: line.currency,
      comment: line.comment,
      reconcile: line.reconcile,
    };
  });
};

/**
 * parseRecurringBlock parses a single `~` block into a RecurringTransaction.
 */
const parseRecurringBlock = (
  blockLines: string[],
  aliases: Map<string, string>,
): RecurringTransaction => {
  const header = blockLines[0];
  const commentIdx = header.indexOf(';');
  let metaRaw = '';
  let headMain = header;
  if (commentIdx >= 0) {
    metaRaw = header.slice(commentIdx + 1).trim();
    headMain = header.slice(0, commentIdx);
  }
  headMain = headMain.trim().replace(/^~\s*/, '');
  // parts[0] is the (hledger) period expression; the schedule is read from the
  // metadata comment instead, so only the payee is taken from the header.
  const parts = headMain.split(/\s{2,}/);
  const payee = parts.slice(1).join('  ').trim();

  const meta = parseMetadata(metaRaw);
  if (!meta.next) {
    throw new Error('Recurring transaction is missing its next date');
  }
  if (!meta.unit) {
    throw new Error('Recurring transaction is missing its schedule');
  }

  const period: ParsedPeriod = {
    intervalCount: meta.intervalCount ?? 1,
    unit: meta.unit,
    weekday: meta.unit === 'week' ? (meta.weekday ?? 1) : undefined,
    dayOfMonth: meta.unit === 'month' ? (meta.dayOfMonth ?? 1) : undefined,
  };

  const expenselines = parsePostings(blockLines.slice(1), aliases);

  return {
    id: meta.id || makeRecurId(),
    intervalCount: period.intervalCount,
    unit: period.unit,
    weekday: period.weekday,
    dayOfMonth: period.dayOfMonth,
    nextDate: meta.next,
    endDate: meta.end,
    adjustToWorkday: meta.workday,
    payee,
    comment: meta.comment,
    expenselines,
  };
};

/**
 * parseRecurringBlocks parses the recurring transactions from the provided
 * blocks (those for which isRecurringBlock returned true), attaching each
 * block's file location and collecting any parse errors.
 */
export const parseRecurringBlocks = (
  blocks: FileBlock[],
  aliases: Map<string, string>,
): { recurring: RecurringTransaction[]; errors: LedgerError[] } => {
  const recurring: RecurringTransaction[] = [];
  const errors: LedgerError[] = [];

  blocks.forEach((block) => {
    try {
      const rt = parseRecurringBlock(block.block.split('\n'), aliases);
      rt.block = block;
      recurring.push(rt);
    } catch (error) {
      errors.push({
        message: 'Failed to parse recurring transaction',
        error,
        block,
      });
    }
  });

  return { recurring, errors };
};

const isHeading = (line: string): boolean => line.trimStart().startsWith('#');

const isDatedTransaction = (line: string): boolean =>
  /^\d{4}[-/]\d{2}[-/]\d{2}/.test(line);

/**
 * lastRecurringBlockEnd returns the index of the last line belonging to the
 * final recurring (`~`) block in the file, or -1 when there are none. Blocks
 * are delimited by blank lines, matching the parser's block splitter.
 */
const lastRecurringBlockEnd = (lines: string[]): number => {
  let end = -1;
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim() === '') {
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j].trim() !== '') {
      j++;
    }
    if (lines[i].trimStart().startsWith('~')) {
      end = j - 1;
    }
    i = j;
  }
  return end;
};

const spliceLines = (
  lines: string[],
  index: number,
  insert: string[],
): string =>
  [...lines.slice(0, index), ...insert, ...lines.slice(index)].join('\n');

/**
 * insertRecurringTransaction returns a copy of the file with the rendered
 * recurring transaction inserted above the regular transactions. Placement, in
 * order of preference:
 *
 *  1. After the last existing recurring transaction, keeping them together.
 *  2. Immediately before the heading that introduces the transactions (the `#`
 *     comment above the first transaction), if there is one.
 *  3. Immediately before the first transaction.
 *  4. At the end of the file when there are no transactions at all.
 *
 * No heading is added for the recurring transactions; they are just placed above
 * the regular ones. This works whether or not the file uses `#` section
 * headings.
 */
export const insertRecurringTransaction = (
  fileContents: string,
  rtText: string,
): string => {
  const lines = fileContents.split('\n');

  const lastEnd = lastRecurringBlockEnd(lines);
  if (lastEnd !== -1) {
    return spliceLines(lines, lastEnd + 1, ['', rtText]);
  }

  const firstTxIdx = lines.findIndex((line) => isDatedTransaction(line));
  if (firstTxIdx === -1) {
    // No transactions yet: append at the end of the file.
    const prefix = fileContents.trim() === '' ? [] : [''];
    return [...lines, ...prefix, rtText].join('\n');
  }

  // Insert before the heading that introduces the transactions, if present,
  // otherwise directly before the first transaction.
  let i = firstTxIdx - 1;
  while (i >= 0 && lines[i].trim() === '') {
    i--;
  }
  const insertAt = i >= 0 && isHeading(lines[i]) ? i : firstTxIdx;
  return spliceLines(lines, insertAt, [rtText, '']);
};

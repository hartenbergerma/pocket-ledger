import type { ISettings } from './settings';
import type { Moment } from 'moment';

/**
 * The example ledger: the file Pocket Ledger creates when there is none yet,
 * and the one the tour shows. Its first line marks it as the example, so the
 * dashboard can offer to replace it with the user's own ledger ("Start your
 * own ledger"). Once that marker is gone, the file is the user's.
 */

/** The first line of the example ledger. */
export const EXAMPLE_MARKER = '; Pocket Ledger example ledger.';

/** The payee the initial balances form starts with. */
export const INITIAL_BALANCES_PAYEE = 'Initial balances';

/** isExampleLedger tells whether the file contents are the example ledger. */
export const isExampleLedger = (contents: string): boolean =>
  contents.trimStart().startsWith(EXAMPLE_MARKER);

/** isBlankLedger tells whether the file holds nothing but whitespace. */
export const isBlankLedger = (contents: string): boolean =>
  contents.trim() === '';

const prefix = (value: string): string => value.replace(/:+$/, '');

/** The account the initial balances are booked against. */
export const openingBalancesAccount = (settings: ISettings): string =>
  `${prefix(settings.equityAccountsPrefix)}:Opening Balances`;

/**
 * exampleLedger returns the example ledger's contents, with the account
 * prefixes and the currency symbol from the settings and dates in the month
 * before `today` (the dashboard shows the last month by default).
 */
export const exampleLedger = (settings: ISettings, today: Moment): string => {
  const assets = prefix(settings.assetAccountsPrefix);
  const liabilities = prefix(settings.liabilityAccountsPrefix);
  const income = prefix(settings.incomeAccountsPrefix);
  const expenses = prefix(settings.expenseAccountsPrefix);
  const $ = settings.currencySymbol;
  const daysAgo = (days: number): string =>
    today.clone().subtract(days, 'days').format('YYYY-MM-DD');

  const tx = (
    days: number,
    payee: string,
    from: string,
    amount: string,
    to: string,
  ): string =>
    `${daysAgo(days)} ${payee}\n    ${from}    ${$}-${amount}\n    ${to}\n`;

  return `${EXAMPLE_MARKER} Replace it with "Start your own ledger" on the dashboard.

; Each transaction starts with its date and payee, followed by one line per
; account. The amounts of a transaction add up to zero, so one line may be
; left without an amount: it takes the rest.

; An account name starts with its account prefix (${assets}, ${liabilities},
; ${income} or ${expenses}, as set in the settings), followed by more specific
; names, separated by colons.

${daysAgo(28)} ${INITIAL_BALANCES_PAYEE}
    ${openingBalancesAccount(settings)}
    ${assets}:Checking    ${$}2450.00
    ${assets}:Savings    ${$}8500.00
    ${assets}:Cash    ${$}60.00
    ${liabilities}:Credit Card    ${$}-180.00

${tx(25, 'Salary', `${income}:Salary`, '3000.00', `${assets}:Checking`)}
${tx(24, 'Maple Court Apartments', `${assets}:Checking`, '1200.00', `${expenses}:Housing:Rent`)}
${tx(20, 'Corner Grocery', `${liabilities}:Credit Card`, '64.20', `${expenses}:Food:Groceries`)}
${tx(15, 'City Transit', `${assets}:Checking`, '45.00', `${expenses}:Transport`)}
${tx(9, 'Corner Grocery', `${liabilities}:Credit Card`, '38.75', `${expenses}:Food:Groceries`)}
${tx(6, 'Credit card payment', `${assets}:Checking`, '180.00', `${liabilities}:Credit Card`)}
${tx(3, 'Transfer to savings', `${assets}:Checking`, '500.00', `${assets}:Savings`)}
; The format is described in the hledger and Ledger manuals:
;     https://hledger.org/hledger.html#journal
;     https://ledger-cli.org/doc/ledger3.html
; Questions and problems: https://github.com/hartenbergerma/pocket-ledger/issues
`;
};

import { bankDayCalendar } from './holidays';

const defaultSettings: ISettings = {
  tutorialIndex: 0,

  currencySymbol: '$',
  ledgerFile: 'transactions.ledger',

  assetAccountsPrefix: 'Assets',
  expenseAccountsPrefix: 'Expenses',
  incomeAccountsPrefix: 'Income',
  liabilityAccountsPrefix: 'Liabilities',
  equityAccountsPrefix: 'Equity',

  showEquityAccounts: false,

  holidayCountry: '',

  accountNameSegments: 0,

  attachmentFolder: '',
};

export interface ISettings {
  /** 0 until part 1 of the tutorial (the dashboard tour) was done, then -1. */
  tutorialIndex: number;

  currencySymbol: string;
  ledgerFile: string;

  assetAccountsPrefix: string;
  expenseAccountsPrefix: string;
  incomeAccountsPrefix: string;
  liabilityAccountsPrefix: string;
  equityAccountsPrefix: string;

  /**
   * showEquityAccounts is whether the dashboard's account list shows equity
   * accounts. Most ledgers only have the one the initial balances are booked
   * against, which is of no use as a filter.
   */
  showEquityAccounts: boolean;

  /**
   * holidayCountry is the ISO country code used to look up bank holidays when
   * adjusting a recurring transaction's date onto a working day. An empty string
   * means only weekends are treated as non-working days; `TARGET` stands for the
   * euro area's bank days.
   */
  holidayCountry: string;

  /**
   * accountNameSegments is how many trailing segments of an account name
   * (the parts between colons) the transaction and recurring lists and the
   * chart legend show, e.g. 2 shows "Expenses:Housing:Rent" as
   * "Housing:Rent". 0 shows the full name.
   */
  accountNameSegments: number;

  /**
   * attachmentFolder is the vault folder that files attached to transactions
   * (e.g. photos of receipts) are saved to. An empty string means Obsidian's
   * attachment folder plus `/ledger`.
   */
  attachmentFolder: string;
}

export const settingsWithDefaults = (
  settings: Partial<ISettings>,
): ISettings => {
  const merged = { ...defaultSettings, ...settings };
  // Euro countries used to be offered one by one.
  return { ...merged, holidayCountry: bankDayCalendar(merged.holidayCountry) };
};

const defaultSettings: ISettings = {
  tutorialIndex: 0,
  tutorialFinished: false,

  currencySymbol: '$',
  ledgerFile: 'transactions.ledger',

  assetAccountsPrefix: 'Assets',
  expenseAccountsPrefix: 'Expenses',
  incomeAccountsPrefix: 'Income',
  liabilityAccountsPrefix: 'Liabilities',

  holidayCountry: '',

  accountNameSegments: 0,

  attachmentFolder: '',
};

export interface ISettings {
  /** 0 until part 1 of the tutorial (the dashboard tour) was done, then -1. */
  tutorialIndex: number;

  /**
   * tutorialFinished is set once the tutorial is over for good: the initial
   * balances were added (part 2), or a pasted ledger was opened on the
   * dashboard. Until then the initial balances form explains itself.
   */
  tutorialFinished: boolean;

  currencySymbol: string;
  ledgerFile: string;

  assetAccountsPrefix: string;
  expenseAccountsPrefix: string;
  incomeAccountsPrefix: string;
  liabilityAccountsPrefix: string;

  /**
   * holidayCountry is the ISO country code used to look up public holidays when
   * adjusting a recurring transaction's date onto a working day. An empty string
   * means only weekends are treated as non-working days.
   */
  holidayCountry: string;

  /**
   * accountNameSegments is how many trailing segments of an account name
   * (the parts between colons) the transaction and recurring lists show, e.g.
   * 2 shows "Expenses:Housing:Rent" as "Housing:Rent". 0 shows the full name.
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
): ISettings => ({ ...defaultSettings, ...settings });

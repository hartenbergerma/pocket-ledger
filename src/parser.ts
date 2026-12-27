import { Error, TxError } from './error';
import { isBlankLedger, isExampleLedger } from './example-ledger';
import { roundCents, uniq } from './generic-utils';
import { newLedgerParser } from './ledger-grammar';
import {
  isRecurringBlock,
  parseRecurringBlocks,
  RecurringTransaction,
} from './recurring';
import { ISettings } from './settings';
import {
  dealiasAccount,
  firstDate,
  getTagsFromComment,
  usageScores,
} from './transaction-utils';
import type { Moment } from 'moment';
import { err, ok, Result } from 'neverthrow';

/**
 * TransactionCache contains information from the parsed ledger file. It
 * includes both the raw data that is necessary to reconstruct the ledger file,
 * as well as data structures more useful for interaction.
 */
export interface TransactionCache {
  transactions: EnhancedTransaction[];
  firstDate: Moment;
  payees: string[];

  /**
   * payeeUsage scores how much each payee is used: its transactions, each
   * weighted by age (halving every six months, see usageWeight). Suggestions
   * use it to put the most used payee first among equally good matches.
   */
  payeeUsage: Map<string, number>;

  /**
   * accountUsage scores the postings to each (dealiased) account the same
   * way, used like payeeUsage.
   */
  accountUsage: Map<string, number>;

  /**
   * tags contains a sorted, deduplicated list of all tags (hashtag-style labels
   * stored in transaction comments, e.g. `#vacation`) used in the file.
   */
  tags: string[];

  /**
   * recurringTransactions contains the scheduled transactions parsed from the
   * managed recurring region of the ledger file.
   */
  recurringTransactions: RecurringTransaction[];

  aliases: Map<string, string>;

  /**
   * rawAliases stores the aliases as they come directly from the parser.
   */
  rawAliases: AliasWithBlock[];

  /**
   * rawComments stores the comments as they come directly from the parser.
   */
  rawComments: CommentWithBlock[];

  /**
   * rawAccountDeclarations stores `account` directives as they come directly
   * from the parser.
   */
  rawAccountDeclarations: AccountDeclarationWithBlock[];

  /**
   * parsingErrors contains a list of all errors which occured while parsing the
   * ledger file. If there are any errors, then the results of the transaction
   * cache may not be completely valid due to transactions that could not be
   * parsed. These errors should be displayed to the user so they can be
   * rectified.
   */
  parsingErrors: Error[];

  /**
   * Accounts contains a list of all accounts from the file, dealiased if possible.
   */
  accounts: string[];

  /**
   * expenseAccounts is dealiased and only contains expense accounts.
   */
  expenseAccounts: string[];

  /**
   * assetAccounts is dealiased and only contains asset accounts.
   */
  assetAccounts: string[];

  /**
   * incomeAccounts is dealiased and only contains income accounts.
   */
  incomeAccounts: string[];

  /**
   * liabilityAccounts is dealiased and only contains liability accounts.
   */
  liabilityAccounts: string[];

  /**
   * accountType tells the type of any (dealiased) account name, also one the
   * file does not use yet: its declared type, else the one its prefix gives
   * (see makeAccountTypeLookup).
   */
  accountType: AccountTypeLookup;

  /** isExample is true while the file is the example ledger. */
  isExample: boolean;

  /** isBlank is true while the file holds nothing but whitespace. */
  isBlank: boolean;
}

export interface Expenseline {
  account: string;
  amount?: number;
  comment?: string;
  currency?: string;
  /** The amount is left empty in the file; `amount` is derived from the others. */
  derived?: true;
  reconcile: '' | '*' | '!';
}

export interface EnhancedExpenseLine {
  account: string;
  amount: number;
  comment?: string;
  currency?: string;
  dealiasedAccount: string;
  /** The amount is left empty in the file; `amount` is derived from the others. */
  derived?: true;
  reconcile: '' | '*' | '!';
}

export interface Commentline {
  comment: string;
}

export interface Transaction {
  type: 'tx';
  blockLine: number;
  value: {
    check?: number;
    comment?: string;
    date: string;
    payee: string;
    expenselines: (Expenseline | Commentline)[];
  };
}

export interface EnhancedTransaction {
  type: 'tx';
  blockLine: number;
  block: FileBlock;
  value: {
    check?: number;
    comment?: string;
    date: string;
    payee: string;
    expenselines: (EnhancedExpenseLine | Commentline)[];
  };
}

export interface Alias {
  type: 'alias';
  blockLine: number;
  value: {
    left: string;
    right: string;
  };
}

export interface Comment {
  type: 'comment';
  blockLine: number;
  value: string;
}

/**
 * AccountDeclaration represents an `account` directive, which declares an
 * account that may be used in transactions.
 * See https://hledger.org/hledger.html#account
 */
export interface AccountDeclaration {
  type: 'accountDecl';
  blockLine: number;
  value: {
    account: string;
    comment?: string;
  };
}

/**
 * OtherDirective represents a directive which is recognized but otherwise
 * ignored by this plugin, e.g. `commodity 1000.00€`.
 */
export interface OtherDirective {
  type: 'directive';
  blockLine: number;
  value: string;
}

export type AliasWithBlock = Alias & { block: FileBlock };
export type CommentWithBlock = Comment & { block: FileBlock };
export type TransactionWithBlock = Transaction & { block: FileBlock };
export type AccountDeclarationWithBlock = AccountDeclaration & {
  block: FileBlock;
};

export interface FileBlock {
  block: string;
  firstLine: number;
  lastLine: number;
}

type Element =
  Transaction | Alias | Comment | AccountDeclaration | OtherDirective;
type ElementWithBlock = Element & { block: FileBlock };

export const parse = (
  fileContents: string,
  settings: ISettings,
): TransactionCache => {
  const allBlocks = splitIntoBlocks(fileContents);

  // Recurring transactions use Ledger periodic-transaction (`~`) syntax which
  // the grammar below does not handle. They may appear anywhere in the file (as
  // in hledger), so split them out by detecting blocks that begin with `~` and
  // parse them separately. Each block keeps its own line numbers, so the
  // remaining transactions are unaffected.
  const recurringBlocks = allBlocks.filter((block) =>
    isRecurringBlock(block.block),
  );
  const blocks = allBlocks.filter((block) => !isRecurringBlock(block.block));

  const errors: Error[] = [];
  const results: ElementWithBlock[] = blocks
    .map((block): ElementWithBlock[] | undefined => {
      const parser = newLedgerParser();

      // TODO: Sorting may only make sense if comments are not a top-level
      // element. They need to be tied to an alias (move all aliases to the top
      // of the file) or a transaction (sort by date)

      try {
        const innerresults = parser.feed(block.block).finish() as Element[][];
        if (innerresults.length !== 1) {
          // Returning multiple results means that the results were ambiguous
          errors.push({
            message: 'Ambiguous parsing results for block in ledger file',
            block,
          });
          return undefined;
        }
        const elements = innerresults[0];
        return assignLineNumbersToElements(elements, block);
      } catch (error) {
        errors.push({
          message: 'Failed to parse block in ledger file',
          error,
          block,
        });
        return undefined;
      }
    })
    .filter((val): val is ElementWithBlock[] => !!val)
    .flat(1);

  const aliases: AliasWithBlock[] = [];
  const comments: CommentWithBlock[] = [];
  const rawTxs: TransactionWithBlock[] = [];
  const accountDeclarations: AccountDeclarationWithBlock[] = [];
  results.forEach((el) => {
    switch (el.type) {
      case 'alias':
        aliases.push(el);
        break;
      case 'comment':
        comments.push(el);
        break;
      case 'tx':
        rawTxs.push(el);
        break;
      case 'accountDecl':
        accountDeclarations.push(el);
        break;
      case 'directive':
        // Recognized but not used by this plugin.
        break;
    }
  });

  const aliasMap = parseAliases(aliases);

  const { recurring: recurringTransactions, errors: recurringErrors } =
    parseRecurringBlocks(recurringBlocks, aliasMap);
  errors.push(...recurringErrors);

  const txs: EnhancedTransaction[] = rawTxs
    .map((tx): EnhancedTransaction | undefined => {
      let hadError = false;
      fillMissingAmount(tx).mapErr((e) => {
        errors.push(e);
        hadError = true;
      });

      if (hadError) {
        return undefined;
      }

      try {
        const newExpenseLines = tx.value.expenselines.map(
          (line): Commentline | EnhancedExpenseLine => {
            if (!('account' in line)) {
              return line;
            }
            return {
              account: line.account,
              dealiasedAccount: dealiasAccount(line.account, aliasMap),
              comment: line.comment,
              currency: line.currency,
              reconcile: line.reconcile,
              amount: line.amount || 0, // safe due to fillMissingAmount
              derived: line.derived,
            };
          },
        );

        return {
          ...tx,
          value: {
            ...tx.value,
            expenselines: newExpenseLines,
          },
        };
      } catch (error) {
        console.error('ledger: could not read a transaction', tx, error);
      }
    })
    .filter((tx): tx is EnhancedTransaction => !!tx);

  const payees = uniq(
    txs
      .map(({ value }) => value.payee)
      .sort((a, b) => (a.toLowerCase() > b.toLowerCase() ? 1 : -1)),
  );
  const tags = uniq(
    txs
      .flatMap(({ value }) => getTagsFromComment(value.comment))
      .sort((a, b) => (a.toLowerCase() > b.toLowerCase() ? 1 : -1)),
  );
  const usedAccounts = txs.flatMap(({ value }) =>
    value.expenselines.flatMap((line) =>
      'dealiasedAccount' in line ? [line.dealiasedAccount] : [],
    ),
  );
  const declaredAccounts = accountDeclarations.map(({ value }) =>
    dealiasAccount(value.account, aliasMap),
  );
  const accounts = uniq(
    [...usedAccounts, ...declaredAccounts].sort((a, b) =>
      a.toLowerCase() > b.toLowerCase() ? 1 : -1,
    ),
  );

  // Recent uses count more (see usageWeight).
  const now = window.moment();
  const txDates = txs.map(({ value }) => window.moment(value.date));
  const payeeUsage = usageScores(
    txs.map(({ value }, i) => ({ name: value.payee, date: txDates[i] })),
    now,
  );
  const accountUsage = usageScores(
    txs.flatMap(({ value }, i) =>
      value.expenselines.flatMap((line) =>
        'dealiasedAccount' in line
          ? [{ name: line.dealiasedAccount, date: txDates[i] }]
          : [],
      ),
    ),
    now,
  );

  const getAccountType = makeAccountTypeLookup(
    accountDeclarations,
    aliasMap,
    settings,
  );
  const assetAccounts: string[] = [];
  const expenseAccounts: string[] = [];
  const incomeAccounts: string[] = [];
  const liabilityAccounts: string[] = [];
  accounts.forEach((c) => {
    switch (getAccountType(c)) {
      case 'asset':
        assetAccounts.push(c);
        break;
      case 'expense':
        expenseAccounts.push(c);
        break;
      case 'income':
        incomeAccounts.push(c);
        break;
      case 'liability':
        liabilityAccounts.push(c);
        break;
    }
  });

  const firstTxDate = firstDate(txs);

  return {
    firstDate: firstTxDate,
    aliases: aliasMap,
    rawAliases: aliases,
    rawComments: comments,
    rawAccountDeclarations: accountDeclarations,
    transactions: txs,
    payees,
    payeeUsage,
    accountUsage,
    tags,
    recurringTransactions,
    accounts,
    parsingErrors: errors,

    assetAccounts,
    expenseAccounts,
    incomeAccounts,
    liabilityAccounts,
    accountType: getAccountType,
    isExample: isExampleLedger(fileContents),
    isBlank: isBlankLedger(fileContents),
  };
};

export type AccountType =
  'asset' | 'liability' | 'equity' | 'income' | 'expense' | 'unknown';

export type AccountTypeLookup = (account: string) => AccountType;

const accountTypeFromTagValue = (value: string): AccountType | undefined => {
  switch (value.toLowerCase()) {
    case 'a':
    case 'asset':
    case 'assets':
    case 'c': // Cash is a subtype of Asset
    case 'cash':
      return 'asset';
    case 'l':
    case 'liability':
    case 'liabilities':
      return 'liability';
    case 'e':
    case 'equity':
    case 'v': // Conversion, UnrealisedGain and Imbalance are subtypes of Equity
    case 'conversion':
    case 'u':
    case 'unrealisedgain':
    case 'unrealizedgain':
    case 'm':
    case 'imbalance':
      return 'equity';
    case 'r':
    case 'revenue':
    case 'revenues':
    case 'income':
    case 'g': // Gain is a subtype of Revenue
    case 'gain':
      return 'income';
    case 'x':
    case 'expense':
    case 'expenses':
      return 'expense';
    default:
      return undefined;
  }
};

/**
 * parseAccountTypeTag extracts the account type from the comment of an
 * `account` directive, declared with a `type:` tag.
 * See https://hledger.org/hledger.html#account-types
 */
export const parseAccountTypeTag = (
  comment: string | undefined,
): AccountType | undefined => {
  if (!comment) {
    return undefined;
  }
  const match = /(?:^|[\s,])type:\s*([^,\s]+)/i.exec(comment);
  return match ? accountTypeFromTagValue(match[1]) : undefined;
};

/**
 * isUnderPrefix tells whether the account is the prefix account itself or one
 * of its subaccounts. Whole segments only: "ExpensesOther" is not under
 * "Expenses". A trailing colon in the prefix is ignored, and an empty prefix
 * matches nothing.
 */
const isUnderPrefix = (account: string, prefix: string): boolean => {
  const name = prefix.replace(/:+$/, '');
  return name !== '' && (account === name || account.startsWith(`${name}:`));
};

/**
 * isEquityByName tells whether an account is named as equity, as hledger
 * recognises it: "Equity" or one of its subaccounts, in any capitals.
 */
const isEquityByName = (account: string): boolean =>
  /^equity(:|$)/i.test(account);

/**
 * makeAccountTypeLookup creates a function which categorizes an account name.
 * Types declared on `account` directives take precedence and are inherited by
 * subaccounts, as in hledger. Accounts without a declared type fall back to
 * matching the account name prefixes from the plugin settings, and accounts
 * under "Equity" (which has no prefix setting) are equity.
 */
export const makeAccountTypeLookup = (
  accountDeclarations: AccountDeclaration[],
  aliases: Map<string, string>,
  settings: ISettings,
): AccountTypeLookup => {
  const declaredTypes = new Map<string, AccountType>();
  accountDeclarations.forEach(({ value }) => {
    const declaredType = parseAccountTypeTag(value.comment);
    if (declaredType) {
      declaredTypes.set(dealiasAccount(value.account, aliases), declaredType);
    }
  });

  return (account: string): AccountType => {
    // Subaccounts inherit the type of the closest declared ancestor.
    let candidate = account;
    while (candidate !== '') {
      const declaredType = declaredTypes.get(candidate);
      if (declaredType) {
        return declaredType;
      }
      const splitAt = candidate.lastIndexOf(':');
      candidate = splitAt === -1 ? '' : candidate.substring(0, splitAt);
    }

    if (isUnderPrefix(account, settings.assetAccountsPrefix)) {
      return 'asset';
    } else if (isUnderPrefix(account, settings.expenseAccountsPrefix)) {
      return 'expense';
    } else if (isUnderPrefix(account, settings.incomeAccountsPrefix)) {
      return 'income';
    } else if (isUnderPrefix(account, settings.liabilityAccountsPrefix)) {
      return 'liability';
    } else if (isEquityByName(account)) {
      return 'equity';
    }
    return 'unknown';
  };
};

/**
 * splitIntoBlocks takes in the contents of a file and divides it into blocks
 * which can be fed into the parser. Blocks are annotated with their start and
 * finish line numbers.
 */
export const splitIntoBlocks = (fileContents: string): FileBlock[] => {
  const blocks: FileBlock[] = [];
  let currentBlock: FileBlock | null = null;

  fileContents.split('\n').forEach((line, i) => {
    // If there is a blank line, save this block and start a new one
    if (line.trim() === '') {
      if (currentBlock) {
        blocks.push(currentBlock);
        currentBlock = null;
      }
      return;
    }

    if (!currentBlock) {
      currentBlock = {
        block: line,
        firstLine: i,
        lastLine: i,
      };
      return;
    }

    currentBlock.block += '\n' + line;
    currentBlock.lastLine = i;
  });

  if (currentBlock) {
    // Don't forget the last one if we don't end with a new line
    blocks.push(currentBlock);
  }

  return blocks;
};

/**
 * assignLineNumbersToElements modifies the provided elements, assigning their
 * firstLine and lastLine properties based on their relative blockLine property
 * and the absolute firstLine and lastLine property in the provided FileBlock.
 */
const assignLineNumbersToElements = (
  elements: Element[],
  block: FileBlock,
): ElementWithBlock[] => {
  if (elements.length === 1) {
    return [
      {
        ...elements[0],
        block,
      },
    ];
  }

  // Each Element in a block should have a blockLine property which is 1-offset.
  return elements.map((element, i): ElementWithBlock => {
    const firstLine = block.firstLine + element.blockLine - 1;
    const lastLine =
      i === elements.length - 1
        ? block.lastLine // Last element
        : elements[i + 1].blockLine - 2 + block.firstLine;
    return {
      ...element,
      block: {
        firstLine,
        lastLine,
        block: block.block
          .split('\n')
          .slice(
            element.blockLine - 1,
            element.blockLine + (lastLine - firstLine),
          )
          .join('\n'),
      },
    };
  });
};

const parseAliases = (aliases: Alias[]): Map<string, string> => {
  const aliasMap = new Map<string, string>();
  aliases.forEach((el) => {
    aliasMap.set(el.value.left, el.value.right);
  });
  return aliasMap;
};

/**
 * fillMissingAmmount attempts to fill any empty amount fields in the
 * transactions expense lines.  Exported only for unit testing. This should not
 * be used outside of the parser.
 */
export const fillMissingAmount = (
  tx: TransactionWithBlock,
): Result<null, TxError> => {
  const lines = tx.value.expenselines;
  let missingLine: Expenseline | undefined;
  let missingIndex = -1;
  let currency = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!('account' in line)) {
      // No account means this line shouldn't have an amount
      continue;
    }

    // Explicit compare to undefined to avoide accidentally comparing to 0
    if (line.amount === undefined) {
      if (missingLine) {
        return err({
          transaction: tx,
          message:
            'Transaction has multiple expense lines without an amount. At most one is allowed.',
        });
      }
      missingLine = line;
      missingIndex = i;
    } else if (line.currency) {
      currency = line.currency;
    }
  }

  if (!missingLine) {
    return ok(null);
  }

  if (currency) {
    missingLine.currency = currency;
  }
  missingLine.derived = true;
  missingLine.amount = roundCents(
    -1 *
      lines.reduce((prev, line, i): number => {
        if (i === missingIndex || !('account' in line)) {
          return prev;
        }

        return line.amount !== undefined ? prev + line.amount : prev;
      }, 0),
  );

  return ok(null);
};

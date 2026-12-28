import type { AccountPrefixes } from './form-utils';
import { newLedgerParser } from './ledger-grammar';
import { isUnderPrefix, parse, Transaction, TransactionCache } from './parser';
import type { ISettings } from './settings';
import { dealiasAccount } from './transaction-utils';

/**
 * Changing an account prefix in the settings: whether the new one can be used,
 * and renaming the accounts in the ledger file to it. Pure functions on the
 * file's contents, without Obsidian, so they can be unit tested.
 */

/** The account types that have an account prefix. */
export type PrefixType = keyof AccountPrefixes;

/** The setting that holds each type's account prefix. */
export const PREFIX_SETTING = {
  asset: 'assetAccountsPrefix',
  liability: 'liabilityAccountsPrefix',
  income: 'incomeAccountsPrefix',
  expense: 'expenseAccountsPrefix',
  equity: 'equityAccountsPrefix',
} as const;

/* ---------- Checking a prefix ---------- */

/**
 * isReadable tells whether accounts with the prefix are read back from a
 * posting and an alias as they were written. Parsing them rather than listing
 * the characters keeps this in step with the grammar.
 */
const isReadable = (prefix: string): boolean => {
  // hledger ends an account name at two spaces or a tab, and reads one in
  // brackets as a virtual posting.
  if (/ {2}|[\t\r\n]|^[:([]|::/.test(prefix)) {
    return false;
  }
  const account = `${prefix}:A`;
  try {
    const tx = newLedgerParser()
      .feed(`2000-01-01 Payee\n    ${account}    $1.00\n    ${prefix}`)
      .finish() as { value: Transaction['value'] }[][];
    const alias = newLedgerParser().feed(`alias a=${prefix}`).finish() as {
      value: { right: string };
    }[][];
    const read = tx[0][0].value.expenselines.map((line) =>
      'account' in line ? line.account : undefined,
    );
    return (
      tx.length === 1 &&
      read.length === 2 &&
      read[0] === account &&
      read[1] === prefix &&
      alias[0][0].value.right === prefix
    );
  } catch {
    return false;
  }
};

/**
 * prefixError explains why a new account prefix (as tidyPrefix returns it)
 * cannot be used for an account type, or returns undefined when it can.
 */
export const prefixError = (
  type: PrefixType,
  prefix: string,
  prefixes: AccountPrefixes,
  aliases: Map<string, string>,
): string | undefined => {
  if (prefix === '') {
    return `Enter the ${type} account prefix.`;
  }
  if (!isReadable(prefix)) {
    return `“${prefix}” cannot be used in account names.`;
  }
  if (dealiasAccount(`${prefix}:A`, aliases) !== `${prefix}:A`) {
    return `“${prefix}” is an alias in the ledger file. Enter the full name.`;
  }
  // Accounts under two prefixes would mix two account types.
  const taken = (Object.keys(prefixes) as PrefixType[]).find(
    (other) =>
      other !== type &&
      (isUnderPrefix(prefix, prefixes[other]) ||
        isUnderPrefix(prefixes[other], prefix)),
  );
  return taken
    ? `“${prefix}” overlaps with “${prefixes[taken]}”, the ${taken} account prefix.`
    : undefined;
};

/* ---------- Renaming ---------- */

// The parts of a line before and after the start of its account name.
const POSTING = /^([ \t]+(?:[!*][ \t]+)?[([]?)([^]*)$/;
const DECLARATION = /^(account[ \t]+)([^]*)$/;
const ALIAS = /^(alias[^=;#|]+=[ \t]*)([^]*)$/;
// Postings follow the first line of a transaction or a schedule.
const ENTRY_START = /^(?:\d{4}[-/]\d{2}[-/]\d{2}|[ \t]*~)/;

// What ends an account name in the grammar.
const ACCOUNT_END = /[$£₤€₳₿₹¥￥₩Р₱₽₴₫;#|\-)\]]| {2}|\t/;

const accountIn = (rest: string): string =>
  rest.split(ACCOUNT_END, 1)[0].trim();

/**
 * renamedAccount returns an account's name after its prefix changed. Where the
 * new prefix lies below the old one ("Assets" to "Assets:Bank"), accounts that
 * already have the new one keep their name.
 */
const renamedAccount = (
  account: string,
  oldPrefix: string,
  newPrefix: string,
): string =>
  !isUnderPrefix(account, oldPrefix) ||
  (isUnderPrefix(newPrefix, oldPrefix) && isUnderPrefix(account, newPrefix))
    ? account
    : newPrefix + account.slice(oldPrefix.length);

/**
 * renameAccountPrefix gives the accounts in a ledger file's contents a new
 * account prefix: in transactions and schedules, `account` directives and the
 * full names of aliases. Only the prefix itself is replaced; everything else,
 * such as payees, comments and spacing, stays as it is. Accounts written with
 * an alias follow the alias. It returns the new contents and how many lines
 * changed.
 */
export const renameAccountPrefix = (
  contents: string,
  oldPrefix: string,
  newPrefix: string,
): { contents: string; count: number } => {
  const lines = contents.split('\n');
  const aliases = new Map<string, string>();
  lines.forEach((line) => {
    const match = ALIAS.exec(line);
    if (match) {
      const left = match[1].slice('alias'.length).replace(/=[ \t]*$/, '');
      aliases.set(left.trim(), accountIn(match[2]));
    }
  });

  let count = 0;
  const rename = (match: RegExpExecArray | null, line: string): string => {
    if (!match) {
      return line;
    }
    const [, before, rest] = match;
    const account = accountIn(rest);
    const renamed = renamedAccount(account, oldPrefix, newPrefix);
    if (renamed === account) {
      return line;
    }
    count++;
    return before + renamed + rest.slice(account.length);
  };
  // An account an alias stands for ("alias Assets=Other") is another one.
  const unlessAliased = (
    match: RegExpExecArray | null,
  ): RegExpExecArray | null => {
    const account = match ? accountIn(match[2]) : '';
    return dealiasAccount(account, aliases) === account ? match : null;
  };

  let inEntry = false;
  const updated = lines.map((line) => {
    if (ENTRY_START.test(line)) {
      inEntry = true;
      return line;
    }
    if (/^[ \t]+\S/.test(line)) {
      return inEntry ? rename(unlessAliased(POSTING.exec(line)), line) : line;
    }
    inEntry = false;
    return ALIAS.test(line)
      ? rename(ALIAS.exec(line), line)
      : rename(unlessAliased(DECLARATION.exec(line)), line);
  });
  return { contents: updated.join('\n'), count };
};

/**
 * renamePreview tells how many lines renaming would change, and whether the
 * file already has accounts with the new prefix: the renamed ones then cannot
 * be told apart from them any more.
 */
export const renamePreview = (
  contents: string,
  oldPrefix: string,
  newPrefix: string,
): { count: number; merges: boolean } => {
  // Counts the lines with a prefix by renaming it to a name of its own.
  const linesWith = (prefix: string): number =>
    renameAccountPrefix(contents, prefix, '\u0000').count;
  const renamedInside = isUnderPrefix(oldPrefix, newPrefix)
    ? linesWith(oldPrefix)
    : 0;
  return {
    count: renameAccountPrefix(contents, oldPrefix, newPrefix).count,
    merges: linesWith(newPrefix) > renamedInside,
  };
};

type Entry = TransactionCache['transactions'][number]['value'];

/**
 * renameIsSafe compares a ledger file before and after renaming as Pocket
 * Ledger reads it: the same transactions and schedules with the same amounts,
 * and every account under its expected name.
 */
export const renameIsSafe = (
  before: string,
  after: string,
  oldPrefix: string,
  newPrefix: string,
  settings: ISettings,
): boolean => {
  const expected = (account: string): string =>
    renamedAccount(account, oldPrefix, newPrefix);
  const summary = (
    contents: string,
    name: (account: string) => string,
  ): string => {
    const txCache = parse(contents, settings);
    const postings = (lines: Entry['expenselines']): unknown[] =>
      lines.map((line) =>
        'dealiasedAccount' in line
          ? [name(line.dealiasedAccount), line.amount, line.comment]
          : line.comment,
      );
    return JSON.stringify([
      txCache.parsingErrors.length,
      txCache.transactions.map(({ value }) => [
        value.date,
        value.payee,
        value.comment,
        postings(value.expenselines),
      ]),
      txCache.recurringTransactions.map((rt) => [
        rt.payee,
        rt.nextDate,
        postings(rt.expenselines),
      ]),
      [...new Set(txCache.accounts.map(name))].sort(),
    ]);
  };
  return summary(before, expected) === summary(after, (account) => account);
};

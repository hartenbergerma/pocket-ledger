import { ParseError } from '../src/error';
import {
  AliasWithBlock,
  EnhancedTransaction,
  FileBlock,
  fillMissingAmount,
  makeAccountTypeLookup,
  parse,
  parseAccountTypeTag,
  splitIntoBlocks,
  TransactionWithBlock,
} from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import { assert } from 'console';
import * as moment from 'moment';

window.moment = moment;

const emptyBlock: FileBlock = {
  firstLine: -1,
  lastLine: -1,
  block: '',
};

const settings = settingsWithDefaults({});

describe('splitIntoBlocks()', () => {
  test('simple example', () => {
    const input = ['line1', 'line2', 'line3'].join('\n');
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(1);
    if (!result[0]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
  });
  test('when there is a trailing new line', () => {
    const input = ['line1', 'line2', 'line3', ''].join('\n');
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(1);
    if (!result[0]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
  });
  test('when there are multiple blocks', () => {
    const input = ['line1', 'line2', 'line3', '', 'line4', 'line5'].join('\n');
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(2);
    if (!result[0] || !result[1]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
    expect(result[1].firstLine).toEqual(4);
    expect(result[1].lastLine).toEqual(5);
    expect(result[1].block).toEqual('line4\nline5');
  });
  test('when there are multiple blank lines between blocks', () => {
    const input = ['line1', 'line2', 'line3', '', '', 'line4', 'line5'].join(
      '\n',
    );
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(2);
    if (!result[0] || !result[1]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
    expect(result[1].firstLine).toEqual(5);
    expect(result[1].lastLine).toEqual(6);
    expect(result[1].block).toEqual('line4\nline5');
  });
  test('when there is whitespace on the blank line - 1', () => {
    const input = ['line1', 'line2', 'line3', '\t', 'line4', 'line5'].join(
      '\n',
    );
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(2);
    if (!result[0] || !result[1]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
    expect(result[1].firstLine).toEqual(4);
    expect(result[1].lastLine).toEqual(5);
    expect(result[1].block).toEqual('line4\nline5');
  });
  test('when there is whitespace on the blank line - 2', () => {
    const input = ['line1', 'line2', 'line3', '    ', 'line4', 'line5'].join(
      '\n',
    );
    const result = splitIntoBlocks(input);
    expect(result).toHaveLength(2);
    if (!result[0] || !result[1]) {
      assert(false);
      return; // Appease the type checker
    }
    expect(result[0].firstLine).toEqual(0);
    expect(result[0].lastLine).toEqual(2);
    expect(result[0].block).toEqual('line1\nline2\nline3');
    expect(result[1].firstLine).toEqual(4);
    expect(result[1].lastLine).toEqual(5);
    expect(result[1].block).toEqual('line4\nline5');
  });
});

describe('parsing a ledger file', () => {
  describe('transactions are populated correctly', () => {
    test('when the file is empty', () => {
      const contents = '';
      const txCache = parse(contents, settings);
      expect(txCache.transactions).toHaveLength(0);
    });
    test('when the final expense line has no amount', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              derived: true,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.firstDate).toEqual(window.moment('2021/04/20'));
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('when the final expense has an amount', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('when the sign is in front of the currency', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money
      b:CreditUnion       -$20.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              derived: true,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('when the sign is in front of the currency as well as in the amount', () => {
      // ledger-cli combines the signs in front of the currency and in front of the amount to make it positive again
      // (result for `-$-20.00` is positive, e.g. 20$).
      // We would have previously parsed this as a negative amount (account name would be 'b:CreditUnion       -' though).
      // For now lets just not allow double signs to surface this inconsistency hoping that this is an edge case.
      const contents = `2021/04/20 Obsidian
      e:Spending Money
      b:CreditUnion       -$-20.00`;
      const txCache = parse(contents, settings);
      expect(txCache.transactions).toHaveLength(0);
    });
    test('when the middle expense has no amount', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      e:Food:Grocery
      b:CreditUnion       $-30.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 3,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'e:Food:Grocery',
              dealiasedAccount: 'e:Food:Grocery',
              amount: 10,
              derived: true,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -30,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('when there are not enough amounts', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money
      e:Food:Grocery
      b:CreditUnion       $-30.00`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toHaveLength(1);
      expect(txCache.transactions).toHaveLength(0);
    });
    test('when there are multiple expense lines', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      e:Household Goods   $5.00
      b:CreditUnion       $-25.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 3,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'e:Household Goods',
              dealiasedAccount: 'e:Household Goods',
              amount: 5,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -25,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('when there are multiple transactions', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00
      
2021/04/21   Food Co-op
      e:Food:Groceries    $45.00
      b:CreditUnion       $-45.00`;
      const txCache = parse(contents, settings);
      const expected1: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents.split('\n').slice(0, 3).join('\n'),
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      const expected2: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 4,
          lastLine: 6,
          block: contents.split('\n').slice(4).join('\n'),
        },
        value: {
          date: '2021/04/21',
          payee: 'Food Co-op',
          expenselines: [
            {
              account: 'e:Food:Groceries',
              dealiasedAccount: 'e:Food:Groceries',
              amount: 45,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -45,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.transactions).toHaveLength(2);
      expect(txCache.transactions[0]).toEqual(expected1);
      expect(txCache.transactions[1]).toEqual(expected2);
    });
    test('reconciled lines remove special characters', () => {
      const contents = `2021/04/20 Obsidian
    !  e:Spending Money    $20.00
    * e:Household Goods   $5.00
      b:CreditUnion       $-25.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 3,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '!',
            },
            {
              account: 'e:Household Goods',
              dealiasedAccount: 'e:Household Goods',
              amount: 5,
              currency: '$',
              reconcile: '*',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -25,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('Comments are preserved', () => {
      const contents = `2021/04/20 Obsidian ; testing
      e:Spending Money    $20.00 ; a comment
      e:Household Goods   $5.00
      b:CreditUnion       $-25.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 3,
          block: contents,
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          comment: 'testing',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              comment: 'a comment',
              reconcile: '',
            },
            {
              account: 'e:Household Goods',
              dealiasedAccount: 'e:Household Goods',
              amount: 5,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -25,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('Non-Ascii characters are supported', () => {
      const contents = `2021/01/01 халтура
      счет:наличка:черныйКошель  Р2000.00
      приработок:урлапов`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents,
        },
        value: {
          date: '2021/01/01',
          payee: 'халтура',
          expenselines: [
            {
              account: 'счет:наличка:черныйКошель',
              dealiasedAccount: 'счет:наличка:черныйКошель',
              amount: 2000,
              currency: 'Р',
              reconcile: '',
            },
            {
              account: 'приработок:урлапов',
              dealiasedAccount: 'приработок:урлапов',
              amount: -2000,
              derived: true,
              currency: 'Р',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('Stars in payee are supported', () => {
      const contents = `2021/04/21	CardNr.*******1234
	    e:Spending Money
	    b:CreditUnion			-$20.00`;
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents,
        },
        value: {
          date: '2021/04/21',
          payee: 'CardNr.*******1234',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              derived: true,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
    });
    test('A parsing error tags the result accordingly', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00

      An unexpected line
      
2021/04/21   Food Co-op
      e:Food:Groceries    $45.00
      b:CreditUnion       $-45.00`;
      const txCache = parse(contents, settings);
      const expected1: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 2,
          block: contents.split('\n').slice(0, 3).join('\n'),
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'e:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      const expected2: EnhancedTransaction = {
        type: 'tx',
        blockLine: 1,
        block: {
          firstLine: 6,
          lastLine: 8,
          block: contents.split('\n').slice(6).join('\n'),
        },
        value: {
          date: '2021/04/21',
          payee: 'Food Co-op',
          expenselines: [
            {
              account: 'e:Food:Groceries',
              dealiasedAccount: 'e:Food:Groceries',
              amount: 45,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -45,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      expect(txCache.parsingErrors.length).toEqual(1);
      if (!txCache.parsingErrors[0]) {
        assert(false);
        return; // Appease the type checker
      }
      expect(txCache.parsingErrors[0].message).toEqual(
        'Failed to parse block in ledger file',
      );
      expect(txCache.parsingErrors[0]).toHaveProperty('error');
      expect(txCache.parsingErrors[0]).toHaveProperty('block');
      expect((txCache.parsingErrors[0] as ParseError).block).toEqual({
        block: '      An unexpected line',
        firstLine: 4,
        lastLine: 4,
      });
      expect(txCache.transactions).toHaveLength(2);
      expect(txCache.transactions[0]).toEqual(expected1);
      expect(txCache.transactions[1]).toEqual(expected2);
    });
  });
  describe('payees are populated correctly', () => {
    test('duplicates are removed', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00
      
2021/04/21   Food Co-op
      e:Food:Groceries    $45.00
      b:CreditUnion       $-45.00

2021/04/21   Food Co-op
      e:Food:Groceries    $25.00
      b:CreditUnion       $-25.00`;
      const txCache = parse(contents, settings);
      expect(txCache.payees).toHaveLength(2);
      expect(txCache.payees[0]).toEqual('Food Co-op');
      expect(txCache.payees[1]).toEqual('Obsidian');
    });
  });
  describe('accounts are populated correctly', () => {
    test('duplicates are removed', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00

2021/04/21   Food Co-op
      e:Food:Groceries    $45.00
      b:CreditUnion       $-45.00

2021/04/21   Food Co-op
      e:Food:Groceries    $25.00
      b:CreditUnion       $-25.00`;
      const txCache = parse(contents, settings);
      expect(txCache.accounts).toHaveLength(3);
      expect(txCache.accounts[0]).toEqual('b:CreditUnion');
      expect(txCache.accounts[1]).toEqual('e:Food:Groceries');
      expect(txCache.accounts[2]).toEqual('e:Spending Money');
    });
  });
  describe('tags are populated correctly', () => {
    test('tags are collected, deduplicated, and sorted', () => {
      const contents = `2021/04/20 Obsidian    ; #software
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00

2021/04/21   Food Co-op    ; weekly #groceries
      e:Food:Groceries    $45.00
      b:CreditUnion       $-45.00

2021/04/22   Food Co-op    ; #groceries
      e:Food:Groceries    $25.00
      b:CreditUnion       $-25.00

2021/04/23   Gas
      e:Auto    $30.00
      b:CreditUnion       $-30.00`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.tags).toEqual(['groceries', 'software']);
    });
    test('a file with no tags has an empty tag list', () => {
      const contents = `2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00`;
      const txCache = parse(contents, settings);
      expect(txCache.tags).toEqual([]);
    });
  });
  describe('aliases are parsed and used correctly', () => {
    // TODO: This is testing both aliases and accounts. Split into multiple tests.
    test('accounts are expanded using aliases', () => {
      const contents = `alias e=Expenses
alias c=Liabilities:Credit
alias b=Assets:Banking

2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion       $-20.00
      
2021/04/21   Food Co-op
      e:Food:Groceries    $45.00
      c:Chase             $-45.00

2021/04/21   Food Co-op
      e:Food:Groceries    $25.00
      b:CreditUnion       $-25.00`;

      const customSettings = settingsWithDefaults({
        assetAccountsPrefix: 'Assets',
        expenseAccountsPrefix: 'Expenses',
        incomeAccountsPrefix: 'Income',
        liabilityAccountsPrefix: 'Liabilities',
      });

      const txCache = parse(contents, customSettings);
      expect(txCache.accounts).toHaveLength(4);
      expect(txCache.assetAccounts).toEqual(['Assets:Banking:CreditUnion']);
      expect(txCache.expenseAccounts).toEqual([
        'Expenses:Food:Groceries',
        'Expenses:Spending Money',
      ]);
      expect(txCache.liabilityAccounts).toEqual(['Liabilities:Credit:Chase']);
      expect(txCache.incomeAccounts).toEqual([]);
    });
    test('an account that is the same as the alias', () => {
      const contents = `alias e=Expenses
alias b=Assets:Banking
      
2021/04/20 Obsidian
      e                   $20.00
      b:CreditUnion       $-20.00`;

      const customSettings = settingsWithDefaults({
        assetAccountsPrefix: 'Assets',
        expenseAccountsPrefix: 'Expenses',
        incomeAccountsPrefix: 'Income',
        liabilityAccountsPrefix: 'Liabilities',
      });

      const txCache = parse(contents, customSettings);
      expect(txCache.accounts).toEqual([
        'Assets:Banking:CreditUnion',
        'Expenses',
      ]);
      expect(txCache.assetAccounts).toEqual(['Assets:Banking:CreditUnion']);
      expect(txCache.expenseAccounts).toEqual(['Expenses']);
      expect(txCache.liabilityAccounts).toEqual([]);
      expect(txCache.incomeAccounts).toEqual([]);
    });
  });
  describe('account directives are parsed correctly', () => {
    test('declared accounts are added to the account list', () => {
      const contents = `account Assets:Banking:CreditUnion
account Expenses:Food ; type: X

2021/04/20 Obsidian
      Expenses:Spending Money    $20.00
      Assets:Banking:CreditUnion`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.rawAccountDeclarations).toHaveLength(2);
      expect(txCache.rawAccountDeclarations[0]?.value).toEqual({
        account: 'Assets:Banking:CreditUnion',
        comment: undefined,
      });
      expect(txCache.rawAccountDeclarations[1]?.value).toEqual({
        account: 'Expenses:Food',
        comment: 'type: X',
      });
      expect(txCache.accounts).toEqual([
        'Assets:Banking:CreditUnion',
        'Expenses:Food',
        'Expenses:Spending Money',
      ]);
    });
    test('account names may contain non-ascii characters and spaces', () => {
      const contents = `account Ausgaben:Lebensmittel&Drogerie
account Ausgaben:Wohnen:Miete und Nebenkosten   ; comment`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.accounts).toEqual([
        'Ausgaben:Lebensmittel&Drogerie',
        'Ausgaben:Wohnen:Miete und Nebenkosten',
      ]);
    });
    test('declared types categorize accounts and are inherited by subaccounts', () => {
      const contents = `account Vermögen:Bank   ; type: C
account Vermögen:Bank:Wise
account Vermögen:Bargeld    ; type: C
account Verbindlichkeiten   ; type: L
account Verbindlichkeiten:Eltern
account Eigenkapital    ; type: E
account Einnahmen   ; type: R
account Einnahmen:Gehalt
account Ausgaben    ; type: X
account Ausgaben:Urlaub

2025/08/22 Edeka
    Ausgaben:Lebensmittel&Drogerie    €2.79
    Vermögen:Bank:Sparkasse`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.assetAccounts).toEqual([
        'Vermögen:Bank',
        'Vermögen:Bank:Sparkasse',
        'Vermögen:Bank:Wise',
        'Vermögen:Bargeld',
      ]);
      expect(txCache.liabilityAccounts).toEqual([
        'Verbindlichkeiten',
        'Verbindlichkeiten:Eltern',
      ]);
      expect(txCache.incomeAccounts).toEqual([
        'Einnahmen',
        'Einnahmen:Gehalt',
      ]);
      expect(txCache.expenseAccounts).toEqual([
        'Ausgaben',
        'Ausgaben:Lebensmittel&Drogerie',
        'Ausgaben:Urlaub',
      ]);
    });
    test('declared types take precedence over settings prefixes', () => {
      const contents = `account Expenses:Side Hustle ; type: R

2021/04/20 Client
    Assets:Banking    $100.00
    Expenses:Side Hustle`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.incomeAccounts).toEqual(['Expenses:Side Hustle']);
      expect(txCache.expenseAccounts).toEqual([]);
    });
    test('other directives are ignored without errors', () => {
      const contents = `commodity 1000.00€
decimal-mark .
include other.ledger
P 2024-01-01 € $1.10
D $1000.00

2021/04/20 Obsidian
      Expenses:Spending Money    $20.00
      Assets:Banking:CreditUnion`;
      const txCache = parse(contents, settings);
      expect(txCache.parsingErrors).toEqual([]);
      expect(txCache.transactions).toHaveLength(1);
    });
  });
  describe('makeAccountTypeLookup()', () => {
    test('prefixes match whole account segments only', () => {
      const accountType = makeAccountTypeLookup([], new Map(), settings);
      expect(accountType('Expenses')).toBe('expense');
      expect(accountType('Expenses:Food')).toBe('expense');
      expect(accountType('ExpensesOther:Food')).toBe('unknown');
    });
    test('a trailing colon in a prefix is ignored, an empty one matches nothing', () => {
      const accountType = makeAccountTypeLookup([], new Map(), {
        ...settings,
        expenseAccountsPrefix: 'Expenses:',
        assetAccountsPrefix: '',
      });
      expect(accountType('Expenses:Food')).toBe('expense');
      expect(accountType('Checking')).toBe('unknown');
    });
    test('equity is recognised by its prefix, like the other types', () => {
      const byDefault = makeAccountTypeLookup([], new Map(), settings);
      expect(byDefault('Equity:Opening Balances')).toBe('equity');
      expect(byDefault('Equity')).toBe('equity');
      expect(byDefault('equity')).toBe('unknown');
      expect(byDefault('EquityOther')).toBe('unknown');

      const own = makeAccountTypeLookup([], new Map(), {
        ...settings,
        equityAccountsPrefix: 'Eigenkapital',
      });
      expect(own('Eigenkapital:Opening Balances')).toBe('equity');
      expect(own('Equity:Opening Balances')).toBe('unknown');
    });
    test('the other prefixes come before the equity prefix', () => {
      const accountType = makeAccountTypeLookup([], new Map(), {
        ...settings,
        assetAccountsPrefix: 'Equity',
      });
      expect(accountType('Equity:Shares')).toBe('asset');
    });
    test('subaccounts inherit the closest declared type', () => {
      const { accountType } = parse(
        'account Ausgaben ; type: X\naccount Ausgaben:Erstattung ; type: R',
        settings,
      );
      expect(accountType('Ausgaben:Miete')).toBe('expense');
      expect(accountType('Ausgaben:Erstattung:Bahn')).toBe('income');
    });
  });
  describe('isExample and isBlank', () => {
    test('tell the example ledger and a blank file apart', () => {
      expect(parse('', settings).isBlank).toBe(true);
      expect(parse(' \n\t\n', settings).isBlank).toBe(true);
      expect(parse('; a note', settings).isBlank).toBe(false);
      expect(parse('; a note', settings).isExample).toBe(false);
      expect(
        parse('\n; Pocket Ledger example ledger. Replace it.', settings)
          .isExample,
      ).toBe(true);
    });
  });
  describe('parseAccountTypeTag()', () => {
    test.each([
      ['type: A', 'asset'],
      ['type: C', 'asset'],
      ['type:L', 'liability'],
      ['type: E', 'equity'],
      ['type: V', 'equity'],
      ['type: R', 'income'],
      ['type: x', 'expense'],
      ['type: G', 'income'],
      ['type: U', 'equity'],
      ['type:M', 'equity'],
      ['some comment, type: Liability', 'liability'],
      ['comment without tag', undefined],
      ['A', undefined],
      [undefined, undefined],
    ])('comment %p produces account type %p', (comment, expected) => {
      expect(parseAccountTypeTag(comment)).toEqual(expected);
    });
  });
  describe('multiple elements in a block are parsed correctly', () => {
    // TODO: When there is better preservation of aliases and comments in the tx
    // cache, write more tests to make sure their line numbers are preserved.
    test('when there are multiple aliases and a transaction', () => {
      const contents = `alias e=Expenses
alias b=Banking
2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion`;
      const contentLines = contents.split('\n');
      if (!contentLines[0] || !contentLines[1]) {
        assert(false);
        return; // Appease the type checker
      }
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 3,
        block: {
          firstLine: 2,
          lastLine: 4,
          block: contents.split('\n').splice(2).join('\n'),
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'Expenses:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'Banking:CreditUnion',
              amount: -20,
              derived: true,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      const expectedAlias1: AliasWithBlock = {
        type: 'alias',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 0,
          block: contentLines[0],
        },
        value: {
          left: 'e',
          right: 'Expenses',
        },
      };
      const expectedAlias2: AliasWithBlock = {
        type: 'alias',
        blockLine: 2,
        block: {
          firstLine: 1,
          lastLine: 1,
          block: contentLines[1],
        },
        value: {
          left: 'b',
          right: 'Banking',
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
      expect(txCache.rawComments).toHaveLength(0);
      expect(txCache.rawAliases).toHaveLength(2);
      expect(txCache.rawAliases[0]).toEqual(expectedAlias1);
      expect(txCache.rawAliases[1]).toEqual(expectedAlias2);
    });
    test('when there is an alias and a transaction', () => {
      const contents = `alias e=Expenses
2021/04/20 Obsidian
      e:Spending Money    $20.00
      b:CreditUnion`;
      const contentLines = contents.split('\n');
      if (!contentLines[0]) {
        assert(false);
        return; // Appease the type checker
      }
      const txCache = parse(contents, settings);
      const expected: EnhancedTransaction = {
        type: 'tx',
        blockLine: 2,
        block: {
          firstLine: 1,
          lastLine: 3,
          block: contents.split('\n').slice(1).join('\n'),
        },
        value: {
          date: '2021/04/20',
          payee: 'Obsidian',
          expenselines: [
            {
              account: 'e:Spending Money',
              dealiasedAccount: 'Expenses:Spending Money',
              amount: 20,
              currency: '$',
              reconcile: '',
            },
            {
              account: 'b:CreditUnion',
              dealiasedAccount: 'b:CreditUnion',
              amount: -20,
              derived: true,
              currency: '$',
              reconcile: '',
            },
          ],
        },
      };
      const expectedAlias: AliasWithBlock = {
        type: 'alias',
        blockLine: 1,
        block: {
          firstLine: 0,
          lastLine: 0,
          block: contentLines[0],
        },
        value: {
          left: 'e',
          right: 'Expenses',
        },
      };
      expect(txCache.transactions).toHaveLength(1);
      expect(txCache.transactions[0]).toEqual(expected);
      expect(txCache.rawComments).toHaveLength(0);
      expect(txCache.rawAliases).toHaveLength(1);
      expect(txCache.rawAliases[0]).toEqual(expectedAlias);
    });
  });

  test('complicated example transaction', () => {
    const contents = `alias e=Expenses
alias c=Credit
2019/09/16 Costco
    ;Needs more splits
    e:Food:Grocery                              $236.58
    e:Spending Money                         $30.00  ;  Coat
  * c:Citi                  $-266.58`;
    const txCache = parse(contents, settings);
    const expected: EnhancedTransaction = {
      type: 'tx',
      blockLine: 3,
      block: {
        firstLine: 2,
        lastLine: 6,
        block: contents.split('\n').slice(2).join('\n'),
      },
      value: {
        date: '2019/09/16',
        payee: 'Costco',
        expenselines: [
          {
            comment: 'Needs more splits',
          },
          {
            account: 'e:Food:Grocery',
            dealiasedAccount: 'Expenses:Food:Grocery',
            amount: 236.58,
            reconcile: '',
            currency: '$',
          },
          {
            account: 'e:Spending Money',
            dealiasedAccount: 'Expenses:Spending Money',
            amount: 30,
            reconcile: '',
            currency: '$',
            comment: 'Coat',
          },
          {
            account: 'c:Citi',
            dealiasedAccount: 'Credit:Citi',
            amount: -266.58,
            reconcile: '*',
            currency: '$',
          },
        ],
      },
    };

    expect(txCache.parsingErrors).toHaveLength(0);
    expect(txCache.transactions).toHaveLength(1);
    expect(txCache.transactions[0]).toEqual(expected);
    expect(txCache.payees).toEqual(['Costco']);
    expect(txCache.accounts).toHaveLength(3);
    expect(txCache.accounts[0]).toEqual('Credit:Citi');
    expect(txCache.accounts[1]).toEqual('Expenses:Food:Grocery');
    expect(txCache.accounts[2]).toEqual('Expenses:Spending Money');
  });
});

describe('fillMissingAmount()', () => {
  describe('When there is a comment line', () => {
    test('and the comment is the first line', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              comment: 'This is a comment',
            },
            {
              account: 'account1',
              amount: 10.5,
              reconcile: '',
            },
            {
              account: 'account3',
              amount: -10.5,
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          comment: 'This is a comment',
        },
        {
          account: 'account1',
          amount: 10.5,
          reconcile: '',
        },
        {
          account: 'account3',
          amount: -10.5,
          reconcile: '',
        },
      ]);
    });
    test('and there is a missing amount', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              reconcile: '',
            },
            {
              comment: 'This is a comment',
            },
            {
              account: 'account3',
              amount: -10.5,
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          amount: 10.5,
          derived: true,
          reconcile: '',
        },
        {
          comment: 'This is a comment',
        },
        {
          account: 'account3',
          amount: -10.5,
          reconcile: '',
        },
      ]);
    });
    test('and there are no missing amounts', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              amount: 10.5,
              reconcile: '',
            },
            {
              comment: 'This is a comment',
            },
            {
              account: 'account3',
              amount: -10.5,
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          amount: 10.5,
          reconcile: '',
        },
        {
          comment: 'This is a comment',
        },
        {
          account: 'account3',
          amount: -10.5,
          reconcile: '',
        },
      ]);
    });
    test('and there is an amount that is zero', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              amount: 10.5,
              reconcile: '',
            },
            {
              account: 'account2',
              reconcile: '',
              amount: 0,
            },
            {
              account: 'account3',
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          amount: 10.5,
          reconcile: '',
        },
        {
          account: 'account2',
          reconcile: '',
          amount: 0,
        },
        {
          account: 'account3',
          reconcile: '',
          amount: -10.5,
          derived: true,
        },
      ]);
    });
  });
  test('and there is more than one missing amount', () => {
    const input: TransactionWithBlock = {
      type: 'tx',
      blockLine: -1,
      block: emptyBlock,
      value: {
        date: '2021/12/04',
        payee: 'Testing',
        expenselines: [
          {
            account: 'account1',
            amount: 10.5,
            reconcile: '',
          },
          {
            account: 'account2',
            reconcile: '',
          },
          {
            account: 'account3',
            reconcile: '',
          },
        ],
      },
    };
    const result = fillMissingAmount(input);
    result.match(fail, (e) => {
      expect(e.message).toEqual(
        'Transaction has multiple expense lines without an amount. At most one is allowed.',
      );
      expect(e.transaction).toEqual(input);
    });
    expect(input.value.expenselines).toEqual([
      {
        account: 'account1',
        amount: 10.5,
        reconcile: '',
      },
      {
        account: 'account2',
        reconcile: '',
      },
      {
        account: 'account3',
        reconcile: '',
      },
    ]);
  });
  describe('When there are only two expense lines', () => {
    test('and the first line is missing', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              reconcile: '',
            },
            {
              account: 'account3',
              amount: -10.5,
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          reconcile: '',
          amount: 10.5,
          derived: true,
        },
        {
          account: 'account3',
          amount: -10.5,
          reconcile: '',
        },
      ]);
    });
    test('and the second line is missing', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              amount: 10.5,
              reconcile: '',
            },
            {
              account: 'account3',
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          amount: 10.5,
          reconcile: '',
        },
        {
          account: 'account3',
          reconcile: '',
          amount: -10.5,
          derived: true,
        },
      ]);
    });
  });
  describe('When there are three expense lines', () => {
    test('and the last line is missing', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              reconcile: '',
              amount: 10.5,
            },
            {
              account: 'account1',
              amount: 5,
              reconcile: '',
            },
            {
              account: 'account3',
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          reconcile: '',
          amount: 10.5,
        },
        {
          account: 'account1',
          amount: 5,
          reconcile: '',
        },
        {
          account: 'account3',
          reconcile: '',
          amount: -15.5,
          derived: true,
        },
      ]);
    });
    test('and the middle line is missing', () => {
      const input: TransactionWithBlock = {
        type: 'tx',
        blockLine: -1,
        block: emptyBlock,
        value: {
          date: '2021/12/04',
          payee: 'Testing',
          expenselines: [
            {
              account: 'account1',
              amount: 10.5,
              reconcile: '',
            },
            {
              account: 'account1',
              reconcile: '',
            },
            {
              account: 'account3',
              amount: -15.5,
              reconcile: '',
            },
          ],
        },
      };
      const result = fillMissingAmount(input);
      result.mapErr(fail);
      expect(input.value.expenselines).toEqual([
        {
          account: 'account1',
          amount: 10.5,
          reconcile: '',
        },
        {
          account: 'account1',
          amount: 5,
          derived: true,
          reconcile: '',
        },
        {
          account: 'account3',
          amount: -15.5,
          reconcile: '',
        },
      ]);
    });
  });
});

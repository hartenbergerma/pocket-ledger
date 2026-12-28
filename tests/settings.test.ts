import { settingsWithDefaults } from '../src/settings';

describe('settingsWithDefaults()', () => {
  test('a new installation uses ledger.md', () => {
    expect(settingsWithDefaults({}).ledgerFile).toEqual('ledger.md');
  });

  test('a saved ledger file is kept', () => {
    expect(
      settingsWithDefaults({ ledgerFile: 'transactions.ledger' }).ledgerFile,
    ).toEqual('transactions.ledger');
  });
});

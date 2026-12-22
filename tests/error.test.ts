import { Error, errorLines, errorPlace } from '../src/error';
import { parse } from '../src/parser';
import { settingsWithDefaults } from '../src/settings';
import * as moment from 'moment';

window.moment = moment;

const errorsOf = (ledger: string): Error[] =>
  parse(ledger, settingsWithDefaults({})).parsingErrors;

describe('errorLines', () => {
  test('gives the line the parser stopped at, in the file', () => {
    const [error] = errorsOf(
      [
        '2024-01-01 Shop',
        '    Expenses:Food    $10',
        '    Assets:Cash',
        '',
        '2024-01-02 Bad',
        '    Expenses:Food    $1x0 ??',
        '    Assets:Cash',
      ].join('\n'),
    );
    expect(errorLines(error)).toEqual({ first: 5, last: 7, at: 6 });
    expect(errorPlace(error)).toBe('line 6');
  });

  test('gives the lines of the transaction otherwise', () => {
    const [error] = errorsOf(
      [
        '',
        '2024-01-02 Two missing',
        '    Expenses:Food',
        '    Assets:Cash',
      ].join('\n'),
    );
    expect(errorLines(error)).toEqual({ first: 2, last: 4 });
    expect(errorPlace(error)).toBe('lines 2–4');
  });
});

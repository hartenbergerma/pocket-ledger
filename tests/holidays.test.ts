import {
  EURO_AREA,
  isHoliday,
  isWeekend,
  isWorkday,
  nextWorkday,
  supportedCountries,
} from '../src/holidays';
import { settingsWithDefaults } from '../src/settings';

describe('supportedCountries', () => {
  test('offers a weekends-only option followed by named countries', () => {
    expect(supportedCountries[0]).toEqual({
      code: '',
      name: 'None (weekends only)',
    });
    expect(supportedCountries.length).toBeGreaterThan(50);
    expect(supportedCountries.some((c) => c.code === 'US')).toBe(true);
    // Euro countries are covered by the euro area.
    expect(supportedCountries.some((c) => c.code === 'DE')).toBe(false);
  });
});

describe('isWeekend', () => {
  test('detects Saturday and Sunday', () => {
    expect(isWeekend('2026-06-13')).toBe(true); // Saturday
    expect(isWeekend('2026-06-14')).toBe(true); // Sunday
    expect(isWeekend('2026-06-15')).toBe(false); // Monday
  });
});

describe('isHoliday', () => {
  test('recognizes fixed-date national holidays', () => {
    expect(isHoliday('2026-12-25', 'US')).toBe(true); // Christmas Day (Friday)
    expect(isHoliday('2026-11-03', 'JP')).toBe(true); // Culture Day
    expect(isHoliday('2026-07-07', 'JP')).toBe(false);
  });

  test('recognizes Easter-derived holidays', () => {
    // Good Friday 2026 is April 3 (Easter Sunday April 5 minus 2 days).
    expect(isHoliday('2026-04-03', 'SE')).toBe(true);
  });

  test('recognizes nth-weekday holidays', () => {
    // US Thanksgiving 2026 is the 4th Thursday of November = Nov 26.
    expect(isHoliday('2026-11-26', 'US')).toBe(true);
  });

  test('ignores non-public days such as observances', () => {
    // Valentine's Day is an observance, not a public holiday.
    expect(isHoliday('2026-02-14', 'US')).toBe(false);
  });

  test('has no holidays for an empty country', () => {
    expect(isHoliday('2026-01-01', '')).toBe(false);
  });
});

describe('euro area bank days', () => {
  test('are offered right after the weekends-only option', () => {
    expect(supportedCountries[1].code).toBe(EURO_AREA);
  });

  // From the ECB's list of TARGET closing days.
  test.each([
    '2026-01-01',
    '2026-04-03',
    '2026-04-06',
    '2026-05-01',
    '2026-12-25',
    '2026-12-26',
    '2027-03-26',
    '2027-03-29',
    '2028-04-14',
    '2028-04-17',
  ])('%s is a closing day', (iso) => {
    expect(isHoliday(iso, EURO_AREA)).toBe(true);
  });

  test('national holidays are ordinary bank days', () => {
    expect(isHoliday('2026-05-14', EURO_AREA)).toBe(false); // Ascension Day
    expect(isHoliday('2026-05-25', EURO_AREA)).toBe(false); // Whit Monday
    expect(isHoliday('2028-10-03', EURO_AREA)).toBe(false); // German Unity Day
    expect(isHoliday('2026-12-24', EURO_AREA)).toBe(false);
    expect(isHoliday('2026-12-31', EURO_AREA)).toBe(false);
  });

  test('finds Easter in every year up to 2099, as the library does', () => {
    for (let year = 2020; year < 2100; year++) {
      const easterDays = (code: string): string[] =>
        ['03', '04'].flatMap((month) =>
          Array.from(
            { length: month === '03' ? 31 : 30 },
            (_, i) => `${year}-${month}-${String(i + 1).padStart(2, '0')}`,
          ).filter((iso) => !isWeekend(iso) && isHoliday(iso, code)),
        );
      expect(easterDays(EURO_AREA)).toEqual(easterDays('GB'));
    }
  });

  test('replace the calendars of the euro countries', () => {
    expect(isHoliday('2026-05-14', 'DE')).toBe(false);
    expect(settingsWithDefaults({ holidayCountry: 'DE' }).holidayCountry).toBe(
      EURO_AREA,
    );
    expect(settingsWithDefaults({ holidayCountry: 'JP' }).holidayCountry).toBe(
      'JP',
    );
    expect(settingsWithDefaults({}).holidayCountry).toBe('');
  });

  test('skips the whole Easter weekend', () => {
    expect(nextWorkday('2026-04-03', EURO_AREA)).toBe('2026-04-07');
  });
});

describe('bank days of other regions', () => {
  const closedWeekdays = (year: number, code: string): string[] => {
    const days: string[] = [];
    const day = new Date(Date.UTC(year, 0, 1));
    for (
      ;
      day.getUTCFullYear() === year;
      day.setUTCDate(day.getUTCDate() + 1)
    ) {
      const iso = day.toISOString().slice(0, 10);
      if (!isWeekend(iso, code) && isHoliday(iso, code)) {
        days.push(iso.slice(5));
      }
    }
    return days;
  };

  // Payments Canada's system closure schedule.
  test('Canada', () => {
    expect(closedWeekdays(2026, 'CA').join(' ')).toBe(
      '01-01 04-03 05-18 07-01 09-07 09-30 10-12 11-11 12-25 12-28',
    );
    expect(closedWeekdays(2027, 'CA').join(' ')).toBe(
      '01-01 03-26 05-24 07-01 09-06 09-30 10-11 11-11 12-27 12-28',
    );
  });

  // The Federal Reserve Banks stay open on the Friday before a Saturday holiday.
  test('United States', () => {
    expect(closedWeekdays(2027, 'US').join(' ')).toBe(
      '01-01 01-18 02-15 05-31 07-05 09-06 10-11 11-11 11-25',
    );
    expect(isWorkday('2026-07-03', 'US')).toBe(true);
  });

  test('United Kingdom includes the summer bank holiday', () => {
    expect(closedWeekdays(2027, 'GB').join(' ')).toBe(
      '01-01 03-26 03-29 05-03 05-31 08-30 12-27 12-28',
    );
  });

  test('Australia leaves out holidays of a single state', () => {
    expect(closedWeekdays(2026, 'AU').join(' ')).toBe(
      '01-01 01-26 04-03 04-06 06-08 12-25 12-28',
    );
  });

  test('Switzerland', () => {
    expect(closedWeekdays(2026, 'CH').join(' ')).toBe(
      '01-01 01-02 04-03 04-06 05-01 05-14 05-25 12-25',
    );
  });

  test('counts days on which only the banks are closed', () => {
    expect(nextWorkday('2026-12-31', 'JP')).toBe('2027-01-04');
  });

  test('China leaves out half-day observances', () => {
    expect(isHoliday('2027-03-08', 'CN')).toBe(false);
    expect(isHoliday('2027-10-01', 'CN')).toBe(true);
  });

  test('uses the weekend of the region', () => {
    expect(nextWorkday('2026-06-12', 'SA')).toBe('2026-06-14'); // Fri -> Sun
    expect(isWorkday('2026-06-14', 'SA')).toBe(true);
    expect(isWorkday('2026-06-14', 'JP')).toBe(false);
  });
});

describe('nextWorkday', () => {
  test('returns the same date when it is already a working day', () => {
    expect(nextWorkday('2026-06-15', '')).toBe('2026-06-15'); // Monday
  });

  test('skips weekends', () => {
    expect(nextWorkday('2026-06-13', '')).toBe('2026-06-15'); // Sat -> Mon
  });

  test('skips public holidays', () => {
    // Jan 1 2026 (Thursday) is a US holiday; Jan 2 is a working day.
    expect(nextWorkday('2026-01-01', 'US')).toBe('2026-01-02');
  });

  test('skips a holiday that lands next to a weekend', () => {
    // Dec 25 2026 is a Friday holiday (US); Dec 26-27 is the weekend.
    expect(nextWorkday('2026-12-25', 'US')).toBe('2026-12-28');
  });
});

describe('isWorkday', () => {
  test('combines weekend and holiday checks', () => {
    expect(isWorkday('2026-06-15', 'US')).toBe(true);
    expect(isWorkday('2026-06-13', 'US')).toBe(false); // weekend
    expect(isWorkday('2026-07-07', 'US')).toBe(true); // ordinary Tuesday
  });
});

/**
 * holidays.ts provides the bank days used to move recurring transactions onto a
 * working day. Most calendars come from the `date-holidays` library; where the
 * closing days of a country's payment system are known to differ from its
 * public holidays, `bankHolidayRules` corrects them.
 */

import type { HolidaysTypes } from 'date-holidays';
import * as DateHolidaysModule from 'date-holidays';

export interface Country {
  code: string;
  name: string;
}

// The part of the date-holidays API used here. Declared locally so the code
// stays typed however a tool resolves the package's own typings.
interface HolidaysInstance {
  getCountries(lang?: string): Record<string, string>;
  isHoliday(date: Date): HolidaysTypes.Holiday[] | false;
}
interface HolidaysCtor {
  new (): HolidaysInstance;
  new (country: string, opts: HolidaysTypes.Options): HolidaysInstance;
  new (
    country: string,
    state: string,
    opts: HolidaysTypes.Options,
  ): HolidaysInstance;
}

// date-holidays ships a CommonJS build whose module export *is* the constructor
// and an ESM build that exposes it as the default export. Normalize the two so
// the same code works under the rollup bundle and the (CommonJS) test runner
// without enabling `esModuleInterop` (which would break the `moment` imports in
// the test suite).
const moduleExport = DateHolidaysModule as unknown as
  HolidaysCtor | { default: HolidaysCtor };
const Holidays: HolidaysCtor =
  'default' in moduleExport ? moduleExport.default : moduleExport;

/**
 * The settings code for the euro area's bank days. Longer than the two-letter
 * country codes, so it can never clash with one.
 */
export const EURO_AREA = 'TARGET';

/**
 * Countries and territories whose payments follow the euro area's bank days:
 * the euro countries, their territories that use the euro, and the microstates
 * that use the euro and take part in SEPA. They are not offered separately.
 */
const EURO_COUNTRIES = new Set(
  (
    'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK ' +
    'AX BL GF GP IC MF MQ PM RE YT ' +
    'AD MC SM VA'
  ).split(' '),
);

/**
 * bankDayCalendar returns the calendar a country code belongs to. Earlier
 * versions offered the euro countries one by one, so saved settings may still
 * contain them.
 */
export const bankDayCalendar = (code: string): string =>
  EURO_COUNTRIES.has(code) ? EURO_AREA : code;

/**
 * supportedCountries is the list offered in the settings dropdown. The empty
 * code represents "weekends only" (no calendar), followed by the euro area. The
 * remaining entries come from the library and are sorted by name.
 */
export const supportedCountries: Country[] = (() => {
  const countries = new Holidays().getCountries('en');
  const list = Object.entries(countries)
    .filter(([code]) => !EURO_COUNTRIES.has(code))
    .map(([code, name]): Country => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    { code: '', name: 'None (weekends only)' },
    { code: EURO_AREA, name: 'Euro area (SEPA)' },
    ...list,
  ];
})();

// Holidays instances are comparatively expensive to construct (they parse the
// country's holiday rules), so cache one per country. The timezone is pinned to
// UTC so a date is evaluated as the calendar day it represents, independent of
// the host machine's timezone.
const instances = new Map<string, HolidaysInstance>();

const getInstance = (
  country: string,
  state?: string,
): HolidaysInstance | undefined => {
  const key = state ? `${country}-${state}` : country;
  let instance = instances.get(key);
  if (!instance) {
    const opts: HolidaysTypes.Options = { timezone: 'UTC' };
    try {
      instance = state
        ? new Holidays(country, state, opts)
        : new Holidays(country, opts);
    } catch (error) {
      console.error(`ledger: unknown holiday country "${key}"`, error);
      return undefined;
    }
    instances.set(key, instance);
  }
  return instance;
};

const pad = (n: number): string => (n < 10 ? '0' + n : '' + n);

const toISO = (year: number, month: number, day: number): string =>
  `${year}-${pad(month)}-${pad(day)}`;

const parseUTC = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(Date.UTC(y, m - 1, d));
};

const addDaysISO = (iso: string, days: number): string => {
  const dt = parseUTC(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
};

const weekday = (iso: string): number => parseUTC(iso).getUTCDay();

// Weekends other than Saturday and Sunday (0 is Sunday), from the Unicode CLDR
// week data; Bangladesh is missing there.
const FRIDAY_SATURDAY = [5, 6];
const WEEKENDS: Record<string, number[]> = {
  BD: FRIDAY_SATURDAY,
  BH: FRIDAY_SATURDAY,
  DZ: FRIDAY_SATURDAY,
  EG: FRIDAY_SATURDAY,
  IL: FRIDAY_SATURDAY,
  IR: [5],
  LY: FRIDAY_SATURDAY,
  SA: FRIDAY_SATURDAY,
  SD: FRIDAY_SATURDAY,
};

/**
 * isWeekend returns true if the ISO date falls on the weekend of the provided
 * country: Saturday and Sunday unless the country has another one.
 */
export const isWeekend = (iso: string, countryCode = ''): boolean =>
  (WEEKENDS[countryCode] ?? [6, 0]).includes(weekday(iso));

/**
 * easterSunday returns the ISO date of Easter Sunday (Gregorian calendar, the
 * "Anonymous" algorithm).
 */
const easterSunday = (year: number): string => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return toISO(year, Math.floor(n / 31), (n % 31) + 1);
};

/**
 * isTargetClosingDay returns true on the days TARGET, the euro payment system,
 * is closed besides weekends. SEPA transfers and direct debits follow these
 * days rather than any country's public holidays. See
 * https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html
 */
const isTargetClosingDay = (iso: string): boolean => {
  if (['01-01', '05-01', '12-25', '12-26'].includes(iso.slice(5))) {
    return true;
  }
  const easter = easterSunday(parseInt(iso.slice(0, 4), 10));
  // Good Friday and Easter Monday.
  return iso === addDaysISO(easter, -2) || iso === addDaysISO(easter, 1);
};

/** The nth Monday of a month, as an ISO date. */
const nthMonday = (year: number, month: number, n: number): string => {
  const first = toISO(year, month, 1);
  return addDaysISO(first, ((8 - weekday(first)) % 7) + 7 * (n - 1));
};

/**
 * canadianClosingDays returns the days Canada's payment systems are closed.
 * Holidays on a weekend move to the next weekday that is not taken. See
 * https://www.payments.ca/system-closure-schedule
 */
const canadianClosingDays = (year: number): Set<string> => {
  const days = new Set<string>();
  for (const holiday of [
    `${year}-01-01`,
    addDaysISO(easterSunday(year), -2),
    // Victoria Day: the last Monday before 25 May.
    addDaysISO(`${year}-05-24`, -((weekday(`${year}-05-24`) + 6) % 7)),
    `${year}-07-01`,
    nthMonday(year, 9, 1), // Labour Day
    `${year}-09-30`, // National Day for Truth and Reconciliation
    nthMonday(year, 10, 2), // Thanksgiving
    `${year}-11-11`,
    `${year}-12-25`,
    `${year}-12-26`,
  ]) {
    let day = holiday;
    while (isWeekend(day) || days.has(day)) {
      day = addDaysISO(day, 1);
    }
    days.add(day);
  }
  return days;
};

/**
 * libraryHoliday looks a date up in the library. Public holidays and days on
 * which only the banks are closed count; optional, school and observance days
 * do not.
 */
const libraryHoliday = (
  iso: string,
  country: string,
  state?: string,
): HolidaysTypes.Holiday | undefined => {
  const result = getInstance(country, state)?.isHoliday(parseUTC(iso));
  return result
    ? result.find(({ type }) => type === 'public' || type === 'bank')
    : undefined;
};

const isLibraryHoliday = (
  iso: string,
  country: string,
  state?: string,
): boolean => libraryHoliday(iso, country, state) !== undefined;

// US government offices observe a Saturday holiday on the Friday before, but
// the Federal Reserve Banks stay open that day. See
// https://www.federalreserve.gov/aboutthefed/k8.htm
const isFedHoliday =
  (country: string) =>
  (iso: string): boolean => {
    const holiday = libraryHoliday(iso, country);
    return !!holiday && !(holiday.substitute && weekday(iso) === 5);
  };

/** Calendars that differ from the library's holidays for the whole country. */
const bankHolidayRules: Record<string, (iso: string) => boolean> = {
  [EURO_AREA]: isTargetClosingDay,
  // Closed on holidays observed in both New South Wales and Victoria. See
  // https://www.rba.gov.au/payments-and-infrastructure/rits/business-hours.html
  AU: (iso) =>
    isLibraryHoliday(iso, 'AU', 'NSW') && isLibraryHoliday(iso, 'AU', 'VIC'),
  CA: (iso) => canadianClosingDays(parseInt(iso.slice(0, 4), 10)).has(iso),
  // Swiss Interbank Clearing is also closed on 2 January and 1 May, which are
  // holidays only in some cantons.
  CH: (iso) =>
    ['01-02', '05-01'].includes(iso.slice(5)) || isLibraryHoliday(iso, 'CH'),
  // The library lists days on which only some people get half a day off.
  CN: (iso) =>
    !['03-08', '05-04', '06-01', '08-01'].includes(iso.slice(5)) &&
    isLibraryHoliday(iso, 'CN'),
  // UK payment systems follow the bank holidays of England and Wales.
  GB: (iso) => isLibraryHoliday(iso, 'GB', 'ENG'),
  AS: isFedHoliday('AS'),
  GU: isFedHoliday('GU'),
  PR: isFedHoliday('PR'),
  US: isFedHoliday('US'),
  VI: isFedHoliday('VI'),
};

/**
 * isHoliday returns true if banks are closed for a holiday on the ISO date in
 * the provided country. An empty or unknown country code has no holidays.
 */
export const isHoliday = (iso: string, countryCode: string): boolean => {
  const calendar = bankDayCalendar(countryCode);
  if (!calendar) {
    return false;
  }
  const rule = bankHolidayRules[calendar];
  return rule ? rule(iso) : isLibraryHoliday(iso, calendar);
};

/**
 * isWorkday returns true when the ISO date is neither a weekend nor a bank
 * holiday in the provided country.
 */
export const isWorkday = (iso: string, countryCode: string): boolean =>
  !isWeekend(iso, countryCode) && !isHoliday(iso, countryCode);

/**
 * nextWorkday returns the provided ISO date if it is already a working day,
 * otherwise the next working day after it. A guard limits the search so an
 * unexpected input can never loop indefinitely.
 */
export const nextWorkday = (iso: string, countryCode: string): string => {
  let candidate = iso;
  for (let i = 0; i < 60 && !isWorkday(candidate, countryCode); i++) {
    candidate = addDaysISO(candidate, 1);
  }
  return candidate;
};

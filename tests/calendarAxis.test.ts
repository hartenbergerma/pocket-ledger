import { Interval, makeIntervalPeriods } from '../src/date-utils';
import {
  addYearNames,
  drawCalendarAxis,
  formatAxisPeriod,
  makeAxisBands,
  makeAxisLabels,
  nameAxisBands,
} from '../src/ui/calendarAxis';
import { ChartSvg } from '../src/ui/chartInteraction';
import * as Chartist from 'chartist';
import * as moment from 'moment';

window.moment = moment;
// The bundled plugin imports Chartist as a default export, which it lacks here.
Object.assign(Chartist, { default: Chartist });

type Periods = ReturnType<typeof makeIntervalPeriods>;
const split = (interval: Interval, start: string, end: string): Periods =>
  makeIntervalPeriods(interval, moment(start), moment(end));
// Every character is 7 pixels wide.
const measure = (text: string): number => 7 * text.length;

describe('makeAxisBands()', () => {
  const bands = (
    interval: Interval,
    start: string,
    end: string,
  ): [string, number, number][] =>
    makeAxisBands(split(interval, start, end), interval).map(
      ({ names, from, to }) => [names[0], from, to],
    );

  test('groups months by year', () => {
    expect(bands('month', '2025-12-27', '2026-12-27')).toEqual([
      ['2025', 0, 1],
      ['2026', 1, 13],
    ]);
  });
  test('groups days by month', () => {
    expect(bands('day', '2026-11-27', '2026-12-27')).toEqual([
      ['Nov', 0, 4],
      ['Dec', 4, 31],
    ]);
  });
  test('begins a month at its first day inside a week', () => {
    // October 1 is the Thursday of the week from September 28.
    const [sep, oct] = bands('week', '2026-09-21', '2026-10-11');
    expect(sep).toEqual(['Sep', 0, 1 + 3 / 7]);
    expect(oct).toEqual(['Oct', 1 + 3 / 7, 3]);
  });
  test('begins a month between two weeks when it starts on a Monday', () => {
    expect(bands('week', '2026-05-25', '2026-06-07')).toEqual([
      ['May', 0, 1],
      ['Jun', 1, 2],
    ]);
  });
  test('tells the same month of two years apart', () => {
    expect(bands('week', '2026-12-28', '2027-01-10')).toEqual([
      ['Dec', 0, 4 / 7],
      ['Jan', 4 / 7, 2],
    ]);
  });
  test('has none for years', () => {
    expect(bands('year', '2020-01-01', '2026-12-27')).toEqual([]);
  });
});

describe('nameAxisBands()', () => {
  const names = (
    interval: Interval,
    start: string,
    end: string,
    room: number,
  ): string[] =>
    nameAxisBands(
      makeAxisBands(split(interval, start, end), interval),
      interval,
      room,
      measure,
    );

  test('names all months in full if every whole one has room', () => {
    // The five days of December that come first have none.
    expect(names('week', '2025-12-27', '2026-03-29', 6)).toEqual([
      '',
      'Jan',
      'Feb',
      'Mar',
    ]);
  });
  test('names all months by their first letter otherwise', () => {
    // February has 24 px between January and March with 26.6 px, for 24 px.
    expect(names('week', '2025-12-27', '2026-03-29', 5.9)).toEqual([
      '',
      'J',
      'F',
      'M',
    ]);
  });
  test('shortens each year on its own', () => {
    expect(names('month', '2025-12-27', '2026-12-27', 25)).toEqual([
      "'25",
      '2026',
    ]);
  });
  test('names nothing without room', () => {
    expect(names('week', '2025-12-27', '2026-03-29', 1)).toEqual([
      '',
      '',
      '',
      '',
    ]);
  });
});

describe('addYearNames()', () => {
  const names = (start: string, end: string, room: number): string[] => {
    const weeks = split('week', start, end);
    const months = makeAxisBands(weeks, 'week');
    const years = makeAxisBands(weeks, 'week', 'year');
    const plain = nameAxisBands(months, 'week', room, measure);
    return addYearNames(plain, months, years, room, measure);
  };

  test('writes each year once', () => {
    expect(names('2026-11-02', '2027-02-28', 20)).toEqual([
      'Nov 2026',
      'Dec',
      'Jan 2027',
      'Feb',
    ]);
  });
  test('passes over a month without room for the year', () => {
    expect(names('2026-10-19', '2026-12-27', 20)).toEqual([
      'Oct',
      'Nov 2026',
      'Dec',
    ]);
  });
});

describe('makeAxisLabels()', () => {
  const year = split('month', '2025-12-27', '2026-12-27');

  test('labels all 13 months of a year', () => {
    const wide = makeAxisLabels(year, 'month', 30, measure);
    expect(wide?.labels.join(' ')).toEqual(
      'Dec Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec',
    );
    const narrow = makeAxisLabels(year, 'month', 20, measure);
    expect(narrow?.labels.join('')).toEqual('DJFMAMJJASOND');
  });
  test('labels no month rather than only some of them', () => {
    expect(makeAxisLabels(year, 'month', 9, measure)).toBeNull();
  });
  test('labels weeks with their number, also across New Year', () => {
    const weeks = split('week', '2026-12-21', '2027-01-10');
    expect(makeAxisLabels(weeks, 'week', 20, measure)).toEqual({
      labels: ['52', '53', '1'],
      unit: 'KW',
    });
    expect(makeAxisLabels(weeks, 'week', 18, measure)).toBeNull();
  });
  test('labels the Mondays when there is no room for all days', () => {
    const days = split('day', '2026-12-05', '2026-12-15');
    expect(makeAxisLabels(days, 'day', 9, measure)?.labels.join(',')).toEqual(
      ',,7,,,,,,,14,',
    );
    expect(makeAxisLabels(days, 'day', 19, measure)?.labels[0]).toEqual('5');
  });
  test('shortens quarters and years', () => {
    const quarters = split('quarter', '2025-08-21', '2026-05-15');
    expect(makeAxisLabels(quarters, 'quarter', 20, measure)).toEqual({
      labels: ['Q3', 'Q4', 'Q1', 'Q2'],
      unit: '',
    });
    expect(makeAxisLabels(quarters, 'quarter', 12, measure)).toEqual({
      labels: ['3', '4', '1', '2'],
      unit: 'Q',
    });
    const years = split('year', '2025-08-21', '2026-05-15');
    expect(makeAxisLabels(years, 'year', 25, measure)?.labels).toEqual([
      "'25",
      "'26",
    ]);
  });
});

describe('formatAxisPeriod()', () => {
  test.each([
    ['day', '2026-12-27', '2026-12-27', 'Sun 27 Dec'],
    ['week', '2026-09-07', '2026-09-13', 'KW37 · 7–13 Sep'],
    ['week', '2026-09-28', '2026-10-04', 'KW40 · 28 Sep–4 Oct'],
    ['week', '2026-12-28', '2026-12-28', 'KW53 · 28 Dec'],
    ['month', '2026-09-01', '2026-09-30', 'Sep 2026'],
    ['month', '2025-12-27', '2025-12-31', '27–31 Dec 2025'],
    ['quarter', '2026-07-01', '2026-09-30', 'Q3 2026'],
    ['quarter', '2024-02-10', '2024-03-31', '10 Feb–31 Mar 2024'],
    ['year', '2025-01-01', '2025-12-31', '2025'],
    ['year', '2026-01-01', '2026-12-27', '1 Jan–27 Dec 2026'],
  ] as const)('%p %p to %p is %p', (interval, start, end, text) => {
    expect(
      formatAxisPeriod({ start: moment(start), end: moment(end) }, interval),
    ).toEqual(text);
  });
});

describe('drawCalendarAxis()', () => {
  // jsdom does not lay out text.
  const proto = window.SVGElement.prototype as SVGElement & {
    getComputedTextLength?: () => number;
  };
  beforeAll(() => {
    proto.getComputedTextLength = function (this: SVGElement): number {
      return measure(this.textContent ?? '');
    };
  });
  afterAll(() => {
    delete proto.getComputedTextLength;
  });

  const texts = (svg: ChartSvg): string[] =>
    Array.from(svg.getNode().querySelectorAll('text')).map(
      (el) => el.textContent ?? '',
    );

  test('names the highlighted period in place of the labels around it', () => {
    const svg = new Chartist.Svg('svg') as ChartSvg;
    const chart = { svg, chartRect: { x1: 50, y1: 250, x2: 310, y2: 10 } };
    const periods = split('month', '2025-12-27', '2026-12-27');
    drawCalendarAxis(chart, periods, 'month');
    expect(texts(svg).join(' ')).toEqual('D J F M A M J J A S O N D 2026');

    drawCalendarAxis(chart, periods, 'month', 9);
    // Only one axis, and the box covers J, A, S, O and N.
    expect(texts(svg).join(' ')).toEqual('D J F M A M J D 2026 Sep 2026');
    const box = svg.getNode().querySelector('rect');
    const x = Number(box?.getAttribute('x'));
    expect(x).toBeGreaterThanOrEqual(50);
    expect(x + Number(box?.getAttribute('width'))).toBeLessThanOrEqual(310);
  });

  test('names the year of weeks and days', () => {
    const draw = (interval: Interval, start: string, end: string): string => {
      const svg = new Chartist.Svg('svg') as ChartSvg;
      const chart = { svg, chartRect: { x1: 50, y1: 250, x2: 340, y2: 10 } };
      drawCalendarAxis(chart, split(interval, start, end), interval);
      return texts(svg).join(' ');
    };
    // Without week numbers, the years are below the months.
    expect(draw('week', '2025-07-07', '2026-06-28')).toEqual(
      'J A S O N D J F M A M J 2025 2026',
    );
    expect(draw('day', '2026-11-28', '2026-12-28')).toEqual(
      '30 7 14 21 28 Nov Dec 2026',
    );
  });

  test('keeps the name of the last period inside the chart', () => {
    const svg = new Chartist.Svg('svg') as ChartSvg;
    const chart = { svg, chartRect: { x1: 50, y1: 250, x2: 310, y2: 10 } };
    const periods = split('week', '2026-07-01', '2026-12-27');
    drawCalendarAxis(chart, periods, 'week', periods.length - 1);
    const box = svg.getNode().querySelector('rect');
    expect(
      Number(box?.getAttribute('x')) + Number(box?.getAttribute('width')),
    ).toBe(310);
  });
});

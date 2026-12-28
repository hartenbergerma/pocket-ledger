import { Interval, IntervalPeriod, isWholePeriod } from '../date-utils';
import { ChartCreatedEvent, ChartSvg, periodCenter } from './chartInteraction';
import type { Moment } from 'moment';

/** The free space a label needs beside it, normally and in its short form. */
const LABEL_SPACE = 5;
const SHORT_LABEL_SPACE = 3;

/** Returns the width of a text in pixels. */
type Measure = (text: string) => number;

/**
 * An AxisBand is a stretch of the axis that belongs to one calendar month or
 * year, e.g. all days in December.
 */
export interface AxisBand {
  /** Its name, and a shorter one for where that does not fit. */
  names: [string, string];
  /** Where it begins and ends, as numbers of periods from the start. */
  from: number;
  to: number;
}

/** monthName returns the name of a month, and its first letter. */
const monthName = (month: Moment): [string, string] => {
  const name = month.format('MMM');
  // Some languages number the months, where the first digit is not enough.
  return [
    name,
    /^\d/.test(name) ? month.format('M') : name.charAt(0).toUpperCase(),
  ];
};

/** yearName returns a year in full, and as in '26. */
const yearName = (year: Moment): [string, string] => [
  year.format('YYYY'),
  year.format("'YY"),
];

/** isNamedByMonth tells whether the bands of an axis are months, not years. */
const isNamedByMonth = (interval: Interval): boolean =>
  interval === 'day' || interval === 'week';

/**
 * makeAxisBands groups the periods by month (days and weeks) or by year (months
 * and quarters), or by the given unit. A month can begin in the middle of a
 * week: its band then begins at that day, part of the way through the week.
 */
export const makeAxisBands = (
  periods: IntervalPeriod[],
  interval: Interval,
  unit: 'month' | 'year' = isNamedByMonth(interval) ? 'month' : 'year',
): AxisBand[] => {
  if (interval === 'year') return [];
  const bands: AxisBand[] = [];
  let current: Moment | null = null;
  const begin = (date: Moment, from: number): void => {
    if (current?.isSame(date, unit)) return;
    current = date;
    if (bands.length > 0) bands[bands.length - 1].to = from;
    bands.push({
      names: unit === 'month' ? monthName(date) : yearName(date),
      from,
      to: periods.length,
    });
  };
  periods.forEach(({ start, end }, i) => {
    begin(start, i);
    if (!start.isSame(end, unit)) {
      const days = end.diff(start, 'days') + 1;
      begin(end, i + (days - end.date()) / days);
    }
  });
  return bands;
};

/**
 * nameAxisBands returns the name to write for each band, or an empty one where
 * there is no room. The months are all named in full or all by their first
 * letter: in full if that fits every whole month. Only the parts of a month at
 * both ends of the date range can be too narrow then.
 */
export const nameAxisBands = (
  bands: AxisBand[],
  interval: Interval,
  room: number,
  measure: Measure,
): string[] => {
  const widths = bands.map(({ from, to }) => (to - from) * room);
  const fits = (name: string, i: number): boolean =>
    measure(name) + SHORT_LABEL_SPACE <= widths[i];
  if (!isNamedByMonth(interval)) {
    return bands.map(({ names }, i) => names.find((n) => fits(n, i)) ?? '');
  }
  // The shortest month is still longer than this part of the longest.
  const whole = 0.7 * Math.max(...widths);
  const allFit = bands.every(
    ({ names }, i) => widths[i] < whole || fits(names[0], i),
  );
  const form = allFit ? 0 : 1;
  return bands.map(({ names }, i) => (fits(names[form], i) ? names[form] : ''));
};

/**
 * addYearNames writes each year once, behind the name of its first month with
 * room for it, e.g. "Nov 2026", "Dec", "Jan 2027".
 */
export const addYearNames = (
  names: string[],
  months: AxisBand[],
  years: AxisBand[],
  room: number,
  measure: Measure,
): string[] => {
  const named = [...names];
  years.forEach((year) => {
    const withYear = (i: number): string => `${names[i]} ${year.names[0]}`;
    const first = months.findIndex(
      ({ from, to }, i) =>
        from >= year.from &&
        from < year.to &&
        names[i] !== '' &&
        measure(withYear(i)) + SHORT_LABEL_SPACE <= (to - from) * room,
    );
    if (first >= 0) named[first] = withYear(first);
  });
  return named;
};

/** The labels of the periods, and what they count where they do not say it. */
export interface AxisLabels {
  /** One label per period; an empty one is not shown. */
  labels: string[];
  /** Written once in front of the labels, e.g. "KW" for week numbers. */
  unit: string;
}

/**
 * makeAxisLabels labels every period, in a shorter form where the full one does
 * not fit in the `room` of a period. It returns null when neither does, rather
 * than labels for only some of the periods: the bands below have to do then.
 * Days are the exception, as the Mondays among them are easy to count from.
 */
export const makeAxisLabels = (
  periods: IntervalPeriod[],
  interval: Interval,
  room: number,
  measure: Measure,
): AxisLabels | null => {
  const make = (label: (start: Moment) => string): string[] =>
    periods.map(({ start }) => label(start));
  const fit = (labels: string[], space: number): boolean =>
    labels.every((label) => measure(label) + space <= room);

  let full: string[];
  let short: string[] | null = null;
  let fullUnit = '';
  let shortUnit = '';
  switch (interval) {
    case 'day':
      full = make((day) => day.format('D'));
      if (!fit(full, LABEL_SPACE)) {
        return {
          labels: make((day) => (day.isoWeekday() === 1 ? day.format('D') : '')),
          unit: '',
        };
      }
      break;
    case 'week':
      full = make((week) => String(week.isoWeek()));
      fullUnit = 'KW';
      break;
    case 'month':
      full = make((month) => monthName(month)[0]);
      short = make((month) => monthName(month)[1]);
      break;
    case 'quarter':
      full = make((quarter) => quarter.format('[Q]Q'));
      short = make((quarter) => quarter.format('Q'));
      shortUnit = 'Q';
      break;
    case 'year':
      full = make((year) => yearName(year)[0]);
      short = make((year) => yearName(year)[1]);
      break;
  }
  if (fit(full, LABEL_SPACE)) {
    return { labels: full, unit: fullUnit };
  }
  return short && fit(short, SHORT_LABEL_SPACE)
    ? { labels: short, unit: shortUnit }
    : null;
};

/**
 * formatAxisPeriod names one period exactly, as shown for the selected one:
 * "Sun 27 Dec", "KW40 · 28 Sep–4 Oct", "Sep 2026", "27–31 Dec 2025", "Q3 2026"
 * or "2025".
 */
export const formatAxisPeriod = (
  period: IntervalPeriod,
  interval: Interval,
): string => {
  const { start, end } = period;
  if (interval === 'day') {
    return start.format('ddd D MMM');
  }
  let first = '';
  if (!start.isSame(end, 'day')) {
    first = `${start.format(start.isSame(end, 'month') ? 'D' : 'D MMM')}–`;
  }
  if (interval === 'week') {
    return `KW${end.isoWeek()} · ${first}${end.format('D MMM')}`;
  }
  if (!isWholePeriod(period, interval)) {
    return `${first}${end.format('D MMM YYYY')}`;
  }
  return end.format({ month: 'MMM YYYY', quarter: '[Q]Q YYYY', year: 'YYYY' }[
    interval
  ]);
};

/**
 * drawCalendarAxis draws the x-axis of a finished chart whose periods are
 * equally wide: their labels, the months or years they belong to, and lines
 * where those begin. Months without labels above them have their years below;
 * otherwise the year is part of a month's name. The `highlighted` period is named exactly, on top of the
 * labels around it. Drawing it again replaces the axis.
 */
export const drawCalendarAxis = (
  { svg, chartRect }: ChartCreatedEvent,
  periods: IntervalPeriod[],
  interval: Interval,
  highlighted?: number,
): void => {
  if (!svg || !chartRect || periods.length === 0) return;
  svg.getNode().querySelector('.ledger-chart-axis')?.remove();
  // The first element of the chart, so that the lines are behind the data.
  const axis = svg.elem('g', {}, 'ledger-chart-axis', true);
  const addText = (
    text: string,
    x: number,
    y: number,
    anchor = 'middle',
    className = '',
  ): SVGTextElement => {
    const label = axis
      .elem('text', { x, y, 'text-anchor': anchor }, className)
      .text(text);
    return (label as ChartSvg).getNode() as SVGTextElement;
  };
  const probe = addText('', 0, 0);
  const measure = (text: string): number => {
    probe.textContent = text;
    return probe.getComputedTextLength();
  };

  const { x1: left, x2: right, y1: bottom, y2: top } = chartRect;
  const room = (right - left) / periods.length;
  const axisLabels = makeAxisLabels(periods, interval, room, measure);
  const labelRow = bottom + 17;
  const bandRow = axisLabels ? bottom + 34 : labelRow;
  const bands = makeAxisBands(periods, interval);

  // Measured before the labels, as it takes the place of some of them.
  const box = { from: Infinity, to: -Infinity };
  const highlight = axis.elem('g');
  if (highlighted !== undefined && periods[highlighted]) {
    const center = periodCenter(chartRect, highlighted, periods.length);
    const text = addText(
      formatAxisPeriod(periods[highlighted], interval),
      0,
      bottom + 18,
      'middle',
      'ledger-chart-period-text',
    );
    const width = text.getComputedTextLength() + 16;
    box.from = Math.max(left, Math.min(right - width, center - width / 2));
    box.to = box.from + width;
    text.setAttribute('x', String(box.from + width / 2));
    const shape = `M${center - 5},${bottom + 5}L${center},${bottom}L${center + 5},${bottom + 5}z`;
    highlight.elem('path', { d: shape }, 'ledger-chart-period');
    highlight.elem(
      'rect',
      { x: box.from, y: bottom + 4, width, height: 20, rx: 4 },
      'ledger-chart-period',
    );
    (highlight as ChartSvg).getNode().append(text);
  }
  const isFree = (center: number, width: number): boolean =>
    center + width / 2 < box.from - 4 || center - width / 2 > box.to + 4;

  axisLabels?.labels.forEach((label, i) => {
    if (!label) return;
    const width = measure(label);
    let x = periodCenter(chartRect, i, periods.length);
    // The number of a Monday can be wider than its day, and would touch the
    // line of a month beginning right after it.
    if (bands.some(({ from }) => from === i + 1)) {
      x = Math.min(x, left + (i + 1) * room - width / 2 - 2);
    }
    if (isFree(x, width)) addText(label, x, labelRow);
  });
  if (axisLabels?.unit) {
    addText(axisLabels.unit, left - 8, labelRow, 'end');
  }

  const years = isNamedByMonth(interval)
    ? makeAxisBands(periods, interval, 'year')
    : [];
  let names = nameAxisBands(bands, interval, room, measure);
  if (axisLabels) names = addYearNames(names, bands, years, room, measure);
  bands.forEach(({ from, to }, i) => {
    const x1 = left + from * room;
    const x2 = left + to * room;
    if (i > 0) {
      // Most months begin inside a week. The line only marks the axis then,
      // below the week's label, and so it does for the others.
      const inside = interval === 'week';
      const y1 = inside ? (axisLabels ? bottom + 23 : bottom) : top;
      axis.elem('line', { x1, y1, x2: x1, y2: bandRow + 3 });
    }
    const name = names[i];
    const center = (x1 + x2) / 2;
    if (name && (axisLabels || isFree(center, measure(name)))) {
      addText(name, center, bandRow);
    }
  });
  if (!axisLabels) {
    const yearNames = nameAxisBands(years, 'month', room, measure);
    years.forEach(({ from, to }, i) => {
      const x1 = left + from * room;
      if (i > 0) {
        axis.elem('line', { x1, y1: bottom, x2: x1, y2: bottom + 37 });
      }
      if (yearNames[i]) {
        addText(yearNames[i], left + ((from + to) / 2) * room, bottom + 34);
      }
    });
  }
  // On top of the lines.
  axis.append(highlight);
  probe.remove();
};

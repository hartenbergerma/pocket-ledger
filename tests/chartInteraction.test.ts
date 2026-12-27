import {
  addPeriodTargets,
  alignYAxisLabel,
  ChartCreatedEvent,
  ChartDrawEvent,
  ChartSvg,
  formatChartValue,
  formatExactValue,
  getAxisRange,
  labelsFit,
  makeChartSegment,
  makePeriodSegment,
  makeStartingBalanceSegment,
  spreadLabels,
  widestAxisLabels,
} from '../src/ui/chartInteraction';
import * as Chartist from 'chartist';
import * as moment from 'moment';

window.moment = moment;
// The bundled plugin imports Chartist as a default export, which it lacks here.
Object.assign(Chartist, { default: Chartist });

describe('makeChartSegment()', () => {
  const buckets = ['2026-01-01', '2026-02-01', '2026-03-01'];

  test('shows the complete preceding calendar month for a bucket on the 1st', () => {
    const segment = makeChartSegment(
      buckets,
      2,
      window.moment('2026-02-01'),
      1234,
      'month',
    );
    expect(segment.index).toEqual(2);
    // Bucket 2026-03-01 (1st of March) → show February: 2026-02-01 to 2026-02-28
    expect(segment.filterStart.format('YYYY-MM-DD')).toEqual('2026-02-01');
    expect(segment.filterEnd.format('YYYY-MM-DD')).toEqual('2026-02-28');
    expect(segment.value).toEqual(1234);
  });

  test('formats the label using the month and year for a monthly interval', () => {
    const segment = makeChartSegment(
      buckets,
      1,
      window.moment('2026-01-01'),
      0,
      'month',
    );
    // Bucket 2026-02-01 (1st of Feb) → show January: 2026-01-01 to 2026-01-31
    expect(segment.label).toEqual('January 2026');
  });

  test('formats the label using just the date for a daily interval', () => {
    const segment = makeChartSegment(
      buckets,
      1,
      window.moment('2026-01-01'),
      0,
      'day',
    );
    expect(segment.label).toEqual('01.02.26');
  });

  test('formats the label using the calendar week and date range for a weekly interval', () => {
    const weeklyBuckets = ['2026-03-15', '2026-03-22', '2026-03-29'];
    const segment = makeChartSegment(
      weeklyBuckets,
      2,
      window.moment('2026-03-22'),
      0,
      'week',
    );
    expect(segment.label).toEqual('KW13 (23.03.-29.03.26)');
  });

  test('does not mutate the provided previous boundary', () => {
    const prev = window.moment('2026-02-01');
    makeChartSegment(buckets, 2, prev, 0, 'month');
    expect(prev.format('YYYY-MM-DD')).toEqual('2026-02-01');
  });
});

describe('makePeriodSegment()', () => {
  test('labels a full calendar month period with the month and year', () => {
    const segment = makePeriodSegment(
      2,
      { start: window.moment('2025-09-01'), end: window.moment('2025-09-30') },
      1234,
      'month',
    );
    expect(segment.index).toEqual(2);
    expect(segment.label).toEqual('September 2025');
    expect(segment.filterStart.format('YYYY-MM-DD')).toEqual('2025-09-01');
    expect(segment.filterEnd.format('YYYY-MM-DD')).toEqual('2025-09-30');
    expect(segment.value).toEqual(1234);
  });

  test('labels a clipped first month period with its partial range', () => {
    const segment = makePeriodSegment(
      0,
      { start: window.moment('2025-08-21'), end: window.moment('2025-08-31') },
      0,
      'month',
    );
    expect(segment.label).toEqual('August (21.08.-31.08.25)');
  });

  test('labels a month cut off at its end with its partial range', () => {
    const segment = makePeriodSegment(
      0,
      { start: window.moment('2026-12-01'), end: window.moment('2026-12-27') },
      0,
      'month',
    );
    expect(segment.label).toEqual('December (01.12.-27.12.26)');
  });

  test('labels a week across two years with both years', () => {
    const segment = makePeriodSegment(
      0,
      { start: window.moment('2025-12-29'), end: window.moment('2026-01-04') },
      0,
      'week',
    );
    expect(segment.label).toEqual('KW1 (29.12.25-04.01.26)');
  });

  test('labels a week period with its ISO calendar week', () => {
    const segment = makePeriodSegment(
      1,
      { start: window.moment('2026-03-23'), end: window.moment('2026-03-29') },
      0,
      'week',
    );
    expect(segment.label).toEqual('KW13 (23.03.-29.03.26)');
  });

  test('does not share moments with the provided period', () => {
    const period = {
      start: window.moment('2025-09-01'),
      end: window.moment('2025-09-30'),
    };
    const segment = makePeriodSegment(0, period, 0, 'month');
    segment.filterStart.add(1, 'day');
    expect(period.start.format('YYYY-MM-DD')).toEqual('2025-09-01');
  });
});

describe('makeStartingBalanceSegment()', () => {
  test('labels the first point as the starting balance on its date', () => {
    const segment = makeStartingBalanceSegment('2025-08-21', 1500);
    expect(segment.index).toEqual(0);
    expect(segment.label).toEqual('Starting balance (21.08.25)');
    expect(segment.value).toEqual(1500);
  });

  test('filters transactions to just the opening day', () => {
    const segment = makeStartingBalanceSegment('2025-08-21', 0);
    expect(segment.filterStart.format('YYYY-MM-DD')).toEqual('2025-08-21');
    expect(segment.filterEnd.format('YYYY-MM-DD')).toEqual('2025-08-21');
  });
});

describe('alignYAxisLabel()', () => {
  /** A label draw event with only the fields alignYAxisLabel reads. */
  const labelEvent = (
    pos: 'x' | 'y',
    el: Element,
    y: number,
    height: number,
  ): ChartDrawEvent =>
    ({
      type: 'label',
      axis: { units: { pos } },
      element: { getNode: () => el },
      y,
      height,
    }) as unknown as ChartDrawEvent;

  const makeForeignObjectLabel = (
    y: number,
    height: number,
  ): { dpoint: ChartDrawEvent; el: Element; content: HTMLElement } => {
    const el = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'foreignObject',
    );
    const content = document.createElement('span');
    content.textContent = '€1.5k';
    el.appendChild(content);
    return { dpoint: labelEvent('y', el, y, height), el, content };
  };

  test('ignores draw events which are not y-axis labels', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    expect(alignYAxisLabel({ type: 'grid' })).toBeFalsy();
    expect(alignYAxisLabel(labelEvent('x', el, 180, 80))).toBeFalsy();
  });

  test('re-anchors the label box as a fixed-height strip centered on the tick', () => {
    // Chartist places the box with its bottom edge on the tick (here y=100+80=180).
    const { dpoint, el } = makeForeignObjectLabel(100, 80);
    expect(alignYAxisLabel(dpoint)).toBeTruthy();
    expect(el.getAttribute('height')).toEqual('20');
    expect(el.getAttribute('y')).toEqual('170'); // 180 - 20/2
  });

  test('right-aligns and vertically centers the label content', () => {
    // The alignment itself is the .ledger-y-axis-label rule in styles.css.
    const { dpoint, content } = makeForeignObjectLabel(100, 80);
    alignYAxisLabel(dpoint);
    expect(content.classList.contains('ledger-y-axis-label')).toBe(true);
    expect(content.style.height).toEqual('20px');
  });

  test('anchors plain SVG text labels at the end, centered on the tick', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    expect(alignYAxisLabel(labelEvent('y', el, 180, 80))).toBeTruthy();
    expect(el.getAttribute('text-anchor')).toEqual('end');
    expect(el.getAttribute('dy')).toEqual('0.32em');
  });
});

describe('formatChartValue()', () => {
  test('formats small values exactly', () => {
    expect(formatChartValue(42, '$')).toEqual('$42');
  });

  test('abbreviates thousands', () => {
    expect(formatChartValue(1500, '$')).toEqual('$1.5k');
    expect(formatChartValue(2000, '$')).toEqual('$2k');
  });

  test('abbreviates millions', () => {
    expect(formatChartValue(3_200_000, '$')).toEqual('$3.2M');
  });

  test('keeps the sign in front of the symbol', () => {
    expect(formatChartValue(-1500, '$')).toEqual('-$1.5k');
  });
});

describe('formatExactValue()', () => {
  test('formats with two decimals and thousands separators', () => {
    expect(formatExactValue(1234.5, '$')).toEqual('$1,234.50');
  });

  test('keeps the sign in front of the symbol', () => {
    expect(formatExactValue(-1234.5, '$')).toEqual('-$1,234.50');
  });
});

describe('spreadLabels()', () => {
  test('leaves labels alone that have enough room', () => {
    expect(spreadLabels([50, 10, 30], 15, 0, 100)).toEqual([50, 10, 30]);
  });

  test('moves overlapping labels apart around their average', () => {
    expect(spreadLabels([50, 52], 10, 0, 100)).toEqual([46, 56]);
    expect(spreadLabels([50, 50, 50, 90], 10, 0, 100)).toEqual([
      40, 50, 60, 90,
    ]);
  });

  test('keeps labels between the limits', () => {
    expect(spreadLabels([0, 1], 10, 5, 100)).toEqual([5, 15]);
    expect(spreadLabels([99, 100], 10, 5, 100)).toEqual([90, 100]);
  });

  test('shrinks the gap when the labels do not fit', () => {
    expect(spreadLabels([5, 5, 5], 10, 0, 10)).toEqual([0, 5, 10]);
  });

  test('has nothing to do without labels', () => {
    expect(spreadLabels([], 10, 0, 100)).toEqual([]);
  });
});

describe('widestAxisLabels()', () => {
  test('has one label per order of magnitude on each side of zero', () => {
    expect(widestAxisLabels({ low: -250, high: 15000 }, '$')).toEqual([
      '-$9',
      '-$89',
      '-$889',
      '$9',
      '$89',
      '$889',
      '$8.9k',
      '$88.9k',
    ]);
  });

  test('includes thousands for a range in the millions', () => {
    expect(widestAxisLabels({ low: 0, high: 1.2e6 }, '€')).toContain('€888.8k');
  });

  test('has none for an empty range', () => {
    expect(widestAxisLabels({ low: 0, high: 0 }, '$')).toEqual([]);
  });
});

describe('getAxisRange()', () => {
  test('rounds both ends to whole steps of the axis', () => {
    // 250 px leave room for steps of 250, which are halved from 1000.
    expect(getAxisRange(250, { low: -930, high: 1010 })).toEqual({
      low: -1000,
      high: 1250,
    });
  });
});

describe('labelsFit()', () => {
  test('is true when every label has enough room', () => {
    expect(labelsFit([80, 20, 50], 20, 10, 90)).toBe(true);
    expect(labelsFit([50, 69.5], 20, 10, 90)).toBe(true);
    expect(labelsFit([], 20, 10, 90)).toBe(true);
  });

  test('is false when labels overlap', () => {
    expect(labelsFit([50, 60], 20, 10, 90)).toBe(false);
  });

  test('is false when a label reaches out of the room', () => {
    expect(labelsFit([5, 50], 20, 10, 90)).toBe(false);
    expect(labelsFit([95], 20, 10, 90)).toBe(false);
  });
});

describe('addPeriodTargets()', () => {
  // One pixel per unit, with zero 100 pixels above the bottom.
  const chart = (): { svg: ChartSvg } & Omit<ChartCreatedEvent, 'svg'> => ({
    svg: new Chartist.Svg('svg') as ChartSvg,
    chartRect: { x1: 50, y1: 210, x2: 250, y2: 10 },
    axisY: { projectValue: (value) => value + 100 },
  });
  const targets = (svg: ChartSvg): Element[] =>
    Array.from(svg.getNode().querySelectorAll('.ct-hit-target'));
  const boxes = (svg: ChartSvg): number[][] =>
    targets(svg).map((el) =>
      ['x', 'y', 'width', 'height'].map((name) =>
        Number(el.getAttribute(name)),
      ),
    );
  const onClick = jest.fn();

  test('covers the bars of a period and leaves the rest free', () => {
    const event = chart();
    addPeriodTargets(event, [
      { low: -20, high: 40, onClick },
      { low: 0, high: 60, onClick },
    ]);
    expect(boxes(event.svg)).toEqual([
      [50, 70, 100, 60],
      [150, 50, 100, 60],
    ]);
  });

  test('gives tiny bars a target of a minimum height in the plot area', () => {
    const event = chart();
    addPeriodTargets(event, [
      { low: 0, high: 2, onClick },
      { low: -100, high: -98, onClick },
    ]);
    expect(boxes(event.svg)).toEqual([
      [50, 93, 100, 32],
      [150, 178, 100, 32],
    ]);
  });

  test('cuts off bars that reach out of the plot area', () => {
    const event = chart();
    addPeriodTargets(event, [{ low: -500, high: 500, onClick }]);
    expect(boxes(event.svg)).toEqual([[50, 10, 200, 200]]);
  });

  test('leaves out periods that are null', () => {
    const event = chart();
    addPeriodTargets(event, [null, { low: 0, high: 50, onClick }]);
    expect(targets(event.svg)).toHaveLength(1);
    targets(event.svg)[0].dispatchEvent(new MouseEvent('click'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

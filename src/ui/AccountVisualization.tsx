import type { AccountSelection } from '../account-selection';
import {
  addValueSpace,
  ChartData,
  getNetWorthAccounts,
  linesValueRange,
  makeBalanceData,
  makeNetWorthData,
  makeNetWorthDeltaData,
  makeStackedDeltaData,
  stackBars,
  stackedAccountNames,
  stackedValueRange,
  ValueRange,
  visibleChartBuckets,
  zoomValueRange,
} from '../balance-utils';
import {
  Interval,
  IntervalPeriod,
  makeAxisTicks,
  makeBucketNames,
  makeChartLabelFormatter,
  makeIntervalPeriods,
} from '../date-utils';
import type { TransactionCache } from '../parser';
import { shortenAccountName } from '../transaction-utils';
import {
  addHitTarget,
  addPeriodTargets,
  alignYAxisLabel,
  ChartCreatedEvent,
  ChartRect,
  ChartSegment,
  ChartSvg,
  formatChartValue,
  formatExactValue,
  getAxisRange,
  labelsFit,
  makeChartSegment,
  makePeriodSegment,
  makeStartingBalanceSegment,
  NET_WORTH_CLASS,
  periodCenter,
  splitXAxisLabel,
  spreadLabels,
  useStableListener,
  useYAxisOffset,
  widestAxisLabels,
} from './chartInteraction';
import Chartist, {
  IBarChartOptions,
  IChartistSvg,
  ILineChartOptions,
} from 'chartist';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';
import ChartistGraph from 'react-chartist';
import styled from 'styled-components';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

type ChartMode = 'balance' | 'pnl';

/** The two charts, with the path of each one's icon. */
const CHART_MODES: { id: ChartMode; label: string; icon: string }[] = [
  {
    id: 'balance',
    label: 'Account Balance',
    icon: 'M3 3v18h18 M7 15l4-5 4 3 5-7',
  },
  {
    id: 'pnl',
    label: 'Profit and Loss',
    icon: 'M3 3v18h18 M8 17v-5 M13 17V7 M18 17v-8',
  },
];

const ChartSwitch = styled.div<{ $mobile: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  margin: ${({ $mobile }) => ($mobile ? '8px 0 14px' : '0 0 14px')};
  font-weight: var(--font-semibold, 600);

  .ledger-chart-modes {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 8px;
    background: var(--background-secondary);
  }

  /* The doubled selector outranks Obsidian's own mobile button styles. */
  && button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: ${({ $mobile }) => ($mobile ? 44 : 38)}px;
    height: ${({ $mobile }) => ($mobile ? 38 : 26)}px;
    min-height: 0;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 5px;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    cursor: pointer;
  }

  && button[aria-pressed='true'] {
    background: color-mix(in srgb, var(--text-normal) 20%, transparent);
    color: var(--text-normal);
  }

  svg {
    display: block;
    flex-shrink: 0;
    width: 18px;
    height: 18px;
  }
`;

/** The account names in the colors of the chart, in a row below it. */
const Legend = styled.ul`
  &.ct-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    /* Sets the chart apart from the toolbar of the transactions below. */
    margin: 4px 0 26px;
    padding: 0 0 0 12px;
  }

  &.ct-legend li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 0;
    padding: 0;
    text-align: left;
    overflow-wrap: anywhere;
  }

  &.ct-legend li::before {
    position: static;
    box-sizing: border-box;
    flex: none;
    width: 12px;
    height: 12px;
    border: none;
  }
`;

const Chart = styled.div<{ $mobile: boolean; $selected: boolean }>`
  /* With a selection, a click anywhere on the chart clears it. */
  ${({ $selected }) => ($selected ? 'cursor: pointer;' : '')}

  .ct-label {
    color: var(--text-muted);
  }

  /* Allow two-line x-axis labels to extend below the SVG boundary. */
  svg {
    overflow: visible;
  }

  /*
  Make grid lines consistently visible. The Chartist defaults are nearly
  invisible against the desktop theme and entirely absent on mobile.
  */
  .ct-grid {
    stroke: var(--background-modifier-border);
    stroke-width: 1px;
    stroke-dasharray: 2px;
  }

  /* Restore Chartist's intended right-alignment for y-axis labels (see
  NetWorthVisualization for a full explanation). */
  .ct-label.ct-vertical.ct-start {
    display: flex !important;
    justify-content: flex-end !important;
    align-items: center !important;
    text-align: right !important;
    white-space: nowrap !important;
  }

  .ct-point {
    cursor: pointer;
  }

  /* There is plenty of horizontal room on desktop, so draw the bars wider
  (the default is 10px) to make them easier to read and click. */
  ${({ $mobile }) => ($mobile ? '' : '.ct-bar { stroke-width: 20px; }')}

  .ct-point-selected {
    stroke: var(--interactive-accent);
    stroke-width: 14px;
  }

  /* Drawn over the bars: the net worth line and the values of the selected
  bar or points (see drawLineOverBars and drawValues). */
  .ledger-chart-overlay {
    pointer-events: none;
  }

  .ledger-chart-overlay .ct-line.ledger-chart-leader {
    stroke-width: 2px;
  }

  /* A solid background keeps the values legible over the faded bars. */
  .ledger-chart-value-background {
    fill: var(--background-primary);
  }

  .ledger-chart-value {
    fill: var(--text-normal);
    font-size: 0.875rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  /* When a bucket is selected, the bars in the other buckets are faded out so
  the selected bucket stands out. The selected bars keep their own width and
  per-account colors so the accounts remain distinguishable. */
  .ct-bar-faded,
  .ledger-chart-line-faded {
    opacity: 0.2;
  }
`;

export const AccountVisualization: React.FC<{
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  txCache: TransactionCache;
  selection: AccountSelection;
  startDate: Moment;
  endDate: Moment;
  interval: Interval;
  currencySymbol: string;
  // How many segments of the account names the legend shows (see ISettings).
  accountNameSegments: number;
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  // TODO: Set the default mode based on the type of account selected
  const [mode, setMode] = React.useState<ChartMode>('balance');

  const { accounts } = props.selection;
  // The net worth, when selected too, is the first series of the chart.
  const netWorthAccounts = React.useMemo(
    () =>
      props.selection.netWorth ? getNetWorthAccounts(props.txCache) : null,
    [props.txCache, props.selection.netWorth],
  );
  // Each bar covers exactly one calendar-aligned period (clipped to the date
  // range at both ends) and is labeled with the period it covers, so e.g. the
  // bar with September's profit and loss sits centered on the September tick.
  const periods = makeIntervalPeriods(
    props.interval,
    props.startDate,
    props.endDate,
  );
  const deltas = makeStackedDeltaData(
    props.dailyAccountBalanceMap,
    periods,
    accounts,
    props.txCache.accounts,
  );
  // A name that is null gets no legend entry, but its series keeps its color,
  // so the other accounts look the same in both charts.
  const legend =
    mode === 'pnl' ? stackedAccountNames(accounts, deltas) : accounts;
  const dateBuckets = makeBucketNames(
    props.interval,
    props.startDate,
    props.endDate,
  );

  const visualization =
    mode === 'balance' ? (
      <BalanceVisualization
        dailyAccountBalanceMap={props.dailyAccountBalanceMap}
        allAccounts={props.txCache.accounts}
        accounts={accounts}
        netWorthAccounts={netWorthAccounts}
        dateBuckets={dateBuckets}
        startDate={props.startDate}
        endDate={props.endDate}
        interval={props.interval}
        currencySymbol={props.currencySymbol}
        selectedSegment={props.selectedSegment}
        setSelectedSegment={props.setSelectedSegment}
      />
    ) : (
      <DeltaVisualization
        dailyAccountBalanceMap={props.dailyAccountBalanceMap}
        periods={periods}
        deltas={deltas}
        netWorthAccounts={netWorthAccounts}
        interval={props.interval}
        currencySymbol={props.currencySymbol}
        selectedSegment={props.selectedSegment}
        setSelectedSegment={props.setSelectedSegment}
      />
    );

  return (
    <>
      <ChartSwitch $mobile={Platform.isMobile}>
        <div className="ledger-chart-modes" role="group" aria-label="Chart">
          {CHART_MODES.map(({ id, label, icon }) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-pressed={id === mode}
              onClick={() => {
                if (id === mode) return;
                props.setSelectedSegment(null);
                setMode(id);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={icon} />
              </svg>
            </button>
          ))}
        </div>
        <span>{CHART_MODES.find(({ id }) => id === mode)?.label}</span>
      </ChartSwitch>

      <Chart
        $mobile={Platform.isMobile}
        $selected={props.selectedSegment !== null}
        onClick={(e) => {
          // Points and bars handle their own clicks (see onSelect); a click
          // anywhere else on the chart clears the selection too.
          const target = e.target as Element;
          if (target.closest('.ct-point, .ct-hit-target')) {
            return;
          }
          props.setSelectedSegment(null);
        }}
      >
        {visualization}
      </Chart>

      <Legend className="ct-legend">
        {netWorthAccounts ? (
          <li className={NET_WORTH_CLASS}>Net Worth</li>
        ) : null}
        {legend.map((name, i) =>
          name === null ? null : (
            <li key={i} className={`ct-series-${seriesColor(i)}`} title={name}>
              {shortenAccountName(name, props.accountNameSegments)}
            </li>
          ),
        )}
      </Legend>
    </>
  );
};

const BalanceVisualization: React.FC<{
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  allAccounts: string[];
  accounts: string[];
  // The accounts that make up the net worth, or null while it is not shown.
  netWorthAccounts: Set<string> | null;
  dateBuckets: string[];
  startDate: Moment;
  endDate: Moment;
  interval: Interval;
  currencySymbol: string;
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  // Only plot buckets which fall on or after the first recorded transaction,
  // starting at the first transaction itself when the range begins earlier.
  // All accounts share these buckets, so the visible set is the same for
  // every series.
  const visibleBuckets = visibleChartBuckets(
    props.dailyAccountBalanceMap,
    props.dateBuckets,
  );
  const xs = visibleBuckets.map((bucket) => window.moment(bucket).valueOf());
  const ticks = makeAxisTicks(
    props.interval,
    props.startDate,
    props.endDate,
    props.dateBuckets,
  );

  const balances = props.accounts.map((account) =>
    makeBalanceData(
      props.dailyAccountBalanceMap,
      visibleBuckets,
      account,
      props.allAccounts,
    ),
  );
  const classNames = props.accounts.map((_, i) => seriesClass(i));
  if (props.netWorthAccounts) {
    classNames.unshift(NET_WORTH_CLASS);
    balances.unshift(
      makeNetWorthData(
        props.dailyAccountBalanceMap,
        visibleBuckets,
        props.netWorthAccounts,
      ),
    );
  }

  const data = {
    // Position each point at its true date on a numeric time axis so the axis
    // ticks (placed at calendar boundaries) are decoupled from the points.
    series: balances.map((points, series) => ({
      className: classNames[series],
      data: points.map((d, i) => ({ x: xs[i], y: d.y })),
    })),
  };

  // The axis spans whole days: the points and ticks sit at local midnight, so
  // a range carrying a time of day would project the first of them left of
  // the plot area. Also guard against a zero-width axis (start === end) which
  // would make Chartist divide by zero when projecting points.
  const low = props.startDate.clone().startOf('day').valueOf();
  const high = Math.max(
    props.endDate.clone().startOf('day').valueOf(),
    low + MS_PER_DAY,
  );

  // As in the profit and loss chart, selecting a date scales the axis to it.
  const selected = props.selectedSegment?.index;
  const fullRange = linesValueRange(balances);
  const ownRange =
    selected === undefined ? null : linesValueRange(balances, selected);
  const values =
    selected === undefined
      ? []
      : balances.flatMap((points, i) => {
          const value = points[selected]?.y;
          return typeof value === 'number'
            ? [
                {
                  className: classNames[i],
                  at: value,
                  text: formatExactValue(value, props.currencySymbol),
                },
              ]
            : [];
        });
  const plot = usePlot();
  const zoom =
    fullRange && ownRange
      ? zoomValueRange(fullRange, ownRange, (r) => plot.fits(values, r))
      : null;
  const range = zoom ?? (fullRange && addValueSpace(fullRange));

  const yAxis = useYAxisOffset(
    fullRange ? widestAxisLabels(fullRange, props.currencySymbol) : [],
    selected !== undefined,
  );
  const options: ILineChartOptions = {
    height: '300px',
    width: '100%',
    showArea: false,
    showPoint: true,
    axisY: {
      labelInterpolationFnc: (value: number) =>
        formatChartValue(value, props.currencySymbol),
      offset: yAxis.offset,
      // Both are always set, since Chartist would otherwise keep the last ones.
      low: range?.low,
      high: range?.high,
    },
    axisX: {
      type: Chartist.FixedScaleAxis,
      low,
      high,
      ticks,
      labelInterpolationFnc: makeChartLabelFormatter(
        props.interval,
        ticks.length,
      ),
    },
  };

  const listener = useStableListener({
    created: (chart) => {
      yAxis.onCreated(chart);
      plot.onCreated(chart);
      const { svg, chartRect, axisY } = chart;
      if (selected === undefined || !svg || !chartRect) return;
      // The lines and points are faded together: each on its own, they would
      // show through where they overlap.
      const lines = svg.getNode().querySelector('.ct-series')?.parentElement;
      const clipId = addPlotClip(svg, chartRect);
      lines?.setAttribute('clip-path', `url(#${clipId})`);
      lines?.classList.add('ledger-chart-line-faded');
      const center =
        chartRect.x1 +
        ((xs[selected] - low) / (high - low)) * (chartRect.x2 - chartRect.x1);
      // The points of the selected date stand out on top of them.
      const points = svg.elem('g', {}, 'ledger-chart-overlay');
      values.forEach(({ at }) => {
        const y = chartRect.y1 - (axisY?.projectValue(at) ?? 0);
        points.elem(
          'line',
          { x1: center, y1: y, x2: center + 0.01, y2: y },
          'ct-point ct-point-selected',
        );
      });
      drawValues(
        chart,
        values,
        center,
      );
    },
    draw: (dpoint) => {
      if (splitXAxisLabel(dpoint)) return;
      if (alignYAxisLabel(dpoint)) return;
      if (dpoint.type !== 'point') {
        return;
      }
      const node = dpoint.element.getNode();
      const onSelect = (): void => {
        if (selected !== undefined) {
          props.setSelectedSegment(null);
          return;
        }
        // The first point does not span a full interval — it sits wherever the
        // date range (or the recorded data) begins — so it is presented as the
        // starting balance rather than as a (possibly degenerate) date range.
        if (dpoint.index === 0) {
          props.setSelectedSegment(
            makeStartingBalanceSegment(visibleBuckets[0], dpoint.value.y),
          );
          return;
        }
        props.setSelectedSegment(
          makeChartSegment(
            visibleBuckets,
            dpoint.index,
            window.moment(visibleBuckets[dpoint.index - 1]),
            dpoint.value.y,
            props.interval,
          ),
        );
      };
      node.addEventListener('click', onSelect);
      addHitTarget(dpoint, onSelect);
    },
  });

  return (
    <ChartistGraph
      data={data}
      options={options}
      type="Line"
      listener={listener}
    />
  );
};

/**
 * The colors for the accounts, as numbers of Chartist's series colors in
 * styles.css. Its two greys (4 and 11) are left out: they are hard to see and
 * look like something faded.
 */
const SERIES_COLORS = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12, 13, 14];

/** seriesColor is the number of the color of an account's series. */
const seriesColor = (index: number): number =>
  SERIES_COLORS[index % SERIES_COLORS.length];

/** seriesClass is the class that gives a series its color. */
const seriesClass = (index: number): string =>
  `ct-series-${String.fromCharCode('a'.charCodeAt(0) + seriesColor(index))}`;

/** Gives every clip path an id of its own within the window. */
let clipCount = 0;

/**
 * addPlotClip adds a clip path to `parent` that cuts off what lies outside the
 * plot area, and returns its id. The margin leaves room for whole points on
 * the edge. (Not an inner <svg>: Chartist fails to redraw then.)
 */
const addPlotClip = (parent: IChartistSvg, chartRect: ChartRect): string => {
  const margin = 8;
  const id = `ledger-chart-clip-${clipCount++}`;
  parent.elem('clipPath', { id }).elem('rect', {
    x: chartRect.x1 - margin,
    y: chartRect.y2 - margin,
    width: chartRect.x2 - chartRect.x1 + 2 * margin,
    height: chartRect.y1 - chartRect.y2 + 2 * margin,
  });
  return id;
};

/**
 * drawLineOverBars draws one more series as a line over a finished bar chart,
 * which Chartist cannot do itself. Each point sits in the middle of its bars.
 * The line lets clicks through, so that they reach the bars behind it. While a
 * period is selected, the line is faded like the other bars and cut off where
 * it leaves the plot area, and only the selected point stands out.
 */
const drawLineOverBars = (
  { svg, chartRect, axisY }: ChartCreatedEvent,
  values: (number | null)[],
  selectedIndex: number | undefined,
): void => {
  if (!svg || !chartRect || !axisY) return;
  const points = values.map((value, i) =>
    value === null
      ? null
      : {
          x: periodCenter(chartRect, i, values.length),
          y: chartRect.y1 - axisY.projectValue(value),
        },
  );

  const overlay = svg.elem('g', {}, `${NET_WORTH_CLASS} ledger-chart-overlay`);
  const clipId = addPlotClip(overlay, chartRect);
  const line = overlay.elem(
    'g',
    { 'clip-path': `url(#${clipId})` },
    selectedIndex === undefined ? '' : 'ledger-chart-line-faded',
  );
  const path = points
    // A new line starts after every gap.
    .map((p, i) => (p ? `${points[i - 1] ? 'L' : 'M'}${p.x},${p.y}` : ''))
    .join('');
  line.elem('path', { d: path }, 'ct-line');
  points.forEach((p, i) => {
    if (!p) return;
    const position = { x1: p.x, y1: p.y, x2: p.x + 0.01, y2: p.y };
    if (i === selectedIndex) {
      overlay.elem('line', position, 'ct-point ct-point-selected');
    } else {
      line.elem('line', position, 'ct-point');
    }
  });
};

/** The height of a value in the chart, and the space left and right of it. */
const VALUE_HEIGHT = 20;
const VALUE_PADDING = 6;

/** An amount to write beside its bar or point; the line to it ends at `at`. */
interface ChartValue {
  className: string;
  at: number;
  text: string;
}

/**
 * valueLimits returns the distance and the limits the texts of the values must
 * keep, as spreadLabels and labelsFit take them.
 */
const valueLimits = (
  chartRect: ChartRect,
): [gap: number, min: number, max: number] => [
  VALUE_HEIGHT,
  // There is room above the plot, but the dates are right below it.
  chartRect.y2,
  chartRect.y1 - VALUE_HEIGHT / 2,
];

/**
 * usePlot remembers the plot area of a chart, whose height does not change, to
 * tell whether the texts of some values would fit on it at a given scale, each
 * right beside its bar or point.
 */
const usePlot = (): {
  onCreated: (chart: ChartCreatedEvent) => void;
  fits: (values: ChartValue[], range: ValueRange) => boolean;
} => {
  const rect = React.useRef<ChartRect | null>(null);
  return {
    onCreated: ({ chartRect }) => {
      rect.current = chartRect ?? null;
    },
    fits: (values, range) => {
      if (!rect.current) return false;
      const { y1, y2 } = rect.current;
      const axis = getAxisRange(y1 - y2, range);
      return labelsFit(
        values.map(
          ({ at }) =>
            y1 - ((y1 - y2) * (at - axis.low)) / (axis.high - axis.low),
        ),
        ...valueLimits(rect.current),
      );
    },
  };
};

/**
 * drawValues writes the selected values beside their bar or points, each joined
 * by a line in its account's color to the part it belongs to. Written on the
 * chart itself, values close together would cover each other. The values are
 * aligned on the right, so that their digits line up.
 */
const drawValues = (
  { svg, chartRect, axisY }: ChartCreatedEvent,
  values: ChartValue[],
  center: number,
): void => {
  if (!svg || !chartRect || !axisY || values.length === 0) return;
  const anchors = values.map(({ at }) => chartRect.y1 - axisY.projectValue(at));
  const labels = spreadLabels(anchors, ...valueLimits(chartRect));

  const overlay = svg.elem('g', {}, 'ledger-chart-overlay');
  // All backgrounds come first, so that none covers the value next to it.
  const backgrounds = overlay.elem('g');
  const texts = values.map(({ text }, i) =>
    overlay
      .elem(
        'text',
        { y: labels[i], 'text-anchor': 'end', 'dominant-baseline': 'central' },
        'ledger-chart-value',
      )
      .text(text),
  );
  const width =
    2 * VALUE_PADDING +
    Math.max(
      ...texts.map(
        (text) =>
          ((text as ChartSvg).getNode() as SVGTextElement).getBBox().width,
      ),
    );

  // To the right of them, or to the left near the right edge.
  const side = center + 24 + width <= chartRect.x2 ? 1 : -1;
  const start = center + side * (Platform.isMobile ? 5 : 10);
  const end = center + side * 24;
  const left = side > 0 ? end : end - width;
  values.forEach(({ className }, i) => {
    backgrounds.elem(
      'rect',
      {
        x: left,
        y: labels[i] - VALUE_HEIGHT / 2,
        width,
        height: VALUE_HEIGHT,
        rx: 3,
      },
      'ledger-chart-value-background',
    );
    overlay
      .elem('g', {}, className)
      .elem(
        'path',
        { d: `M${start},${anchors[i]}L${end},${labels[i]}` },
        'ct-line ledger-chart-leader',
      );
    texts[i].attr({ x: left + width - VALUE_PADDING });
  });
};

const DeltaVisualization: React.FC<{
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  periods: IntervalPeriod[];
  // The bars of each selected account (see makeStackedDeltaData).
  deltas: ChartData[];
  // The accounts that make up the net worth, or null while it is not shown.
  netWorthAccounts: Set<string> | null;
  interval: Interval;
  currencySymbol: string;
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  const { periods, deltas } = props;
  // The change in net worth is a line over the bars: stacked with the accounts
  // it is made of, it would count their amounts twice.
  const netWorthDeltas = props.netWorthAccounts
    ? makeNetWorthDeltaData(
        props.dailyAccountBalanceMap,
        periods,
        props.netWorthAccounts,
      )
    : null;

  const data = {
    labels: periods.map((period) => period.start.format('YYYY-MM-DD')),
    series: deltas.map((points, i) => ({
      className: seriesClass(i),
      data: points,
    })),
  };

  const stacks = periods.map((_, i) =>
    stackBars(deltas.map((points) => points[i].y)),
  );
  // Selecting a period scales the axis to it, so that its parts can be told
  // apart next to much larger periods. An empty one has nothing to scale to.
  const selected = props.selectedSegment?.index;
  const fullRange = stackedValueRange(deltas, netWorthDeltas);
  const values: ChartValue[] = [];
  if (selected !== undefined && stacks[selected]) {
    data.series.forEach(({ className, data: points }, i) => {
      const { from, to } = stacks[selected][i];
      const value = points[selected].y ?? 0;
      // An account without transactions in the period has no bar to label.
      if (value !== 0) {
        values.push({
          className,
          at: (from + to) / 2,
          text: formatExactValue(value, props.currencySymbol),
        });
      }
    });
    const netWorth = netWorthDeltas?.[selected].y;
    if (typeof netWorth === 'number') {
      values.push({
        className: NET_WORTH_CLASS,
        at: netWorth,
        text: formatExactValue(netWorth, props.currencySymbol),
      });
    }
  }
  const plot = usePlot();
  const zoom =
    selected === undefined
      ? null
      : zoomValueRange(
          fullRange,
          stackedValueRange(deltas, netWorthDeltas, selected),
          (r) => plot.fits(values, r),
        );

  const yAxis = useYAxisOffset(
    widestAxisLabels(fullRange, props.currencySymbol),
    selected !== undefined,
  );
  const options: IBarChartOptions = {
    height: '300px',
    width: '100%',
    // Stack the per-account bars on top of each other for each date. Grouping
    // them side by side becomes unreadable once more than two accounts are
    // selected, as the bars get too thin and overflow into each other.
    stackBars: true,
    axisY: {
      labelInterpolationFnc: (value: number) =>
        formatChartValue(value, props.currencySymbol),
      offset: yAxis.offset,
      // Chartist would neither make room for the line nor for negative bars
      // below positive ones.
      ...(zoom ?? addValueSpace(fullRange)),
    },
    axisX: {
      labelInterpolationFnc: makeChartLabelFormatter(
        props.interval,
        periods.length,
      ),
    },
  };

  const onSelect = (index: number): void =>
    props.setSelectedSegment(
      selected !== undefined
        ? null
        : makePeriodSegment(
            index,
            periods[index],
            deltas.reduce((sum, points) => sum + (points[index].y ?? 0), 0),
            props.interval,
          ),
    );

  const listener = useStableListener({
    created: (chart) => {
      yAxis.onCreated(chart);
      plot.onCreated(chart);
      addPeriodTargets(
        chart,
        periods.map((_, index) => {
          const bars = stackedValueRange(deltas, netWorthDeltas, index);
          // A period without any bar has nothing to select.
          return bars.low < bars.high
            ? { ...bars, onClick: () => onSelect(index) }
            : null;
        }),
      );
      if (netWorthDeltas) {
        drawLineOverBars(
          chart,
          netWorthDeltas.map((point) => point.y),
          selected,
        );
      }
      if (selected === undefined || !chart.chartRect) return;
      drawValues(
        chart,
        values,
        periodCenter(chart.chartRect, selected, periods.length),
      );
    },
    draw: (dpoint) => {
      if (splitXAxisLabel(dpoint)) return;
      if (alignYAxisLabel(dpoint)) return;
      if (dpoint.type !== 'bar') {
        return;
      }

      // Chartist draws negative bars back over the positive ones.
      const { from, to } = stacks[dpoint.index][dpoint.seriesIndex];
      const { chartRect, axisY } = dpoint;
      const project = (value: number): number =>
        Math.min(
          chartRect.y1,
          Math.max(chartRect.y2, chartRect.y1 - axisY.projectValue(value)),
        );
      dpoint.element.attr({ y1: project(from), y2: project(to) });

      if (selected !== undefined && selected !== dpoint.index) {
        // Fade the bars of the buckets that are not selected so the selected
        // bucket stands out, while leaving the selected bars at their natural
        // width and per-account color.
        dpoint.element.addClass('ct-bar-faded');
      }
    },
  });

  return (
    <ChartistGraph
      data={data}
      options={options}
      type="Bar"
      listener={listener}
    />
  );
};

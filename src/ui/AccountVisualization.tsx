import type { AccountSelection } from '../account-selection';
import {
  ChartData,
  getNetWorthAccounts,
  makeBalanceData,
  makeNetWorthData,
  makeNetWorthDeltaData,
  makeStackedDeltaData,
  stackedAccountNames,
  stackedValueRange,
  visibleChartBuckets,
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
import {
  addHitTarget,
  alignYAxisLabel,
  ChartCreatedEvent,
  ChartSegment,
  formatChartValue,
  formatExactValue,
  makeChartSegment,
  makePeriodSegment,
  makeStartingBalanceSegment,
  splitXAxisLabel,
  useStableListener,
  useYAxisOffset,
} from './chartInteraction';
import Chartist, { IBarChartOptions, ILineChartOptions } from 'chartist';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';
import ChartistGraph from 'react-chartist';
import styled from 'styled-components';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ChartHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
`;

const Legend = styled.div`
  margin-left: auto;
  min-width: 0;
  flex-shrink: 1;

  .ct-legend {
    /* A little breathing room above and below the legend block. */
    margin: 10px 0;
    text-align: left;
  }

  /*
  When there is not enough horizontal room (e.g. on mobile), allow the legend
  entries to wrap onto multiple lines and stack instead of overflowing and
  forcing the chart to scroll sideways. Each entry sits on its own line,
  left-aligned, with a little space between rows.
  */
  .ct-legend li {
    display: block;
    text-align: left;
    max-width: 100%;
    overflow-wrap: anywhere;
    margin-bottom: 8px;
  }

  .ct-legend li:last-child {
    margin-bottom: 0;
  }
`;

const ChartTypeSelector = styled.div<{ $mobile: boolean }>`
  flex-shrink: 1;
  flex-grow: 0;

  /* Give the balance/profit-and-loss selector a bit of breathing room on
  mobile, where it sits stacked above the chart. */
  ${({ $mobile }) => ($mobile ? 'margin: 8px 0 14px;' : '')}
`;

const Chart = styled.div<{ $mobile: boolean }>`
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

  .ct-point,
  .ct-bar {
    cursor: pointer;
  }

  /* There is plenty of horizontal room on desktop, so draw the bars wider
  (the default is 10px) to make them easier to read and click. */
  ${({ $mobile }) => ($mobile ? '' : '.ct-bar { stroke-width: 20px; }')}

  .ct-point-selected {
    stroke: var(--interactive-accent);
    stroke-width: 14px;
  }

  /* The net worth line over the bars (see drawLineOverBars). */
  .ledger-chart-overlay {
    pointer-events: none;
  }

  /* When a bucket is selected, the bars in the other buckets are faded out so
  the selected bucket stands out. The selected bars keep their own width and
  per-account colors so the accounts remain distinguishable. */
  .ct-bar-faded {
    opacity: 0.2;
  }

  .ct-bar-label,
  .ct-point-label {
    fill: var(--text-normal);
    font-size: 0.7rem;
    /* Draw a halo in the background color around the glyphs so the label stays
    legible on top of any bar/series color (e.g. white text on a yellow bar).
    paint-order: stroke renders the stroke behind the fill, turning it into an
    outline rather than covering the text. */
    paint-order: stroke;
    stroke: var(--background-primary);
    stroke-width: 3px;
    stroke-linejoin: round;
    stroke-linecap: round;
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
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  // TODO: Set the default mode based on the type of account selected
  const [mode, setMode] = React.useState('balance');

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
  const legend = [
    ...(netWorthAccounts ? ['Net Worth'] : []),
    ...(mode === 'pnl' ? stackedAccountNames(accounts, deltas) : accounts),
  ];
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
      <ChartHeader>
        <ChartTypeSelector $mobile={Platform.isMobile}>
          <select
            className="dropdown"
            value={mode}
            onChange={(e) => {
              props.setSelectedSegment(null);
              setMode(e.target.value);
            }}
          >
            <option value="balance">Account Balance</option>
            <option value="pnl">Profit and Loss</option>
          </select>
        </ChartTypeSelector>
        <Legend>
          <ul className="ct-legend">
            {legend.map((name, i) =>
              name === null ? null : (
                <li key={i} className={`ct-series-${i}`}>
                  {name}
                </li>
              ),
            )}
          </ul>
        </Legend>
      </ChartHeader>

      <Chart
        $mobile={Platform.isMobile}
        onClick={(e) => {
          // Clicking a point or bar toggles its own selection (handled on the
          // element itself); a click on any empty part of the chart clears it.
          const target = e.target as Element;
          if (
            target.closest(
              '.ct-point, .ct-bar, .ct-point-label, .ct-bar-label, .ct-hit-target',
            )
          ) {
            return;
          }
          props.setSelectedSegment(null);
        }}
      >
        {visualization}
      </Chart>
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
  if (props.netWorthAccounts) {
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
    series: balances.map((points) =>
      points.map((d, i) => ({ x: xs[i], y: d.y })),
    ),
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

  const yAxis = useYAxisOffset();
  const options: ILineChartOptions = {
    height: '300px',
    width: '100%',
    showArea: false,
    showPoint: true,
    axisY: {
      labelInterpolationFnc: (value: number) =>
        formatChartValue(value, props.currencySymbol),
      offset: yAxis.offset,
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
    created: yAxis.onCreated,
    draw: (dpoint) => {
      if (splitXAxisLabel(dpoint)) return;
      if (alignYAxisLabel(dpoint)) return;
      if (dpoint.type !== 'point') {
        return;
      }
      if (props.selectedSegment?.index === dpoint.index) {
        dpoint.element.addClass('ct-point-selected');
        // Draw the exact value above each series' node at the selected date, so
        // that with multiple accounts visible each line shows its own value.
        const label = new Chartist.Svg(
          'text',
          { x: dpoint.x, y: dpoint.y - 12, 'text-anchor': 'middle' },
          'ct-point-label',
        );
        label.text(formatExactValue(dpoint.value.y, props.currencySymbol));
        dpoint.group.append(label);
      }
      const node = dpoint.element.getNode();
      const onSelect = (): void => {
        if (props.selectedSegment?.index === dpoint.index) {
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

/** seriesClass is the class Chartist gives a series for its color. */
const seriesClass = (index: number): string =>
  `ct-series-${String.fromCharCode('a'.charCodeAt(0) + (index % 26))}`;

/**
 * drawLineOverBars draws one more series as a line over a finished bar chart,
 * which Chartist cannot do itself. Each point sits in the middle of its bars.
 * The line lets clicks through, so that they reach the bars behind it. The
 * selected point is marked and shows its value, like on a line chart.
 */
const drawLineOverBars = (
  { svg, chartRect, axisY }: ChartCreatedEvent,
  values: (number | null)[],
  selectedIndex: number | undefined,
  currencySymbol: string,
): void => {
  if (!svg || !chartRect || !axisY) return;
  const step = (chartRect.x2 - chartRect.x1) / values.length;
  const points = values.map((value, i) =>
    value === null
      ? null
      : {
          x: chartRect.x1 + (i + 0.5) * step,
          y: chartRect.y1 - axisY.projectValue(value),
          value,
        },
  );

  const group = svg.elem('g', {}, `${seriesClass(0)} ledger-chart-overlay`);
  const path = points
    // A new line starts after every gap.
    .map((p, i) => (p ? `${points[i - 1] ? 'L' : 'M'}${p.x},${p.y}` : ''))
    .join('');
  group.elem('path', { d: path }, 'ct-line');
  points.forEach((p, i) => {
    if (!p) return;
    const selected = i === selectedIndex;
    group.elem(
      'line',
      { x1: p.x, y1: p.y, x2: p.x + 0.01, y2: p.y },
      selected ? 'ct-point ct-point-selected' : 'ct-point',
    );
    if (selected) {
      group
        .elem(
          'text',
          { x: p.x, y: p.y - 12, 'text-anchor': 'middle' },
          'ct-point-label',
        )
        .text(formatExactValue(p.value, currencySymbol));
    }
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
    // The net worth takes the first color, as in the legend.
    series: deltas.map((points, i) => ({
      className: seriesClass(netWorthDeltas ? i + 1 : i),
      data: points,
    })),
  };

  const yAxis = useYAxisOffset();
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
      // Chartist only scales the axis to the bars, so make room for the line.
      ...(netWorthDeltas ? stackedValueRange(deltas, netWorthDeltas) : {}),
    },
    axisX: {
      labelInterpolationFnc: makeChartLabelFormatter(
        props.interval,
        periods.length,
      ),
    },
  };

  const listener = useStableListener({
    created: (chart) => {
      yAxis.onCreated(chart);
      if (netWorthDeltas) {
        drawLineOverBars(
          chart,
          netWorthDeltas.map((point) => point.y),
          props.selectedSegment?.index,
          props.currencySymbol,
        );
      }
    },
    draw: (dpoint) => {
      if (splitXAxisLabel(dpoint)) return;
      if (alignYAxisLabel(dpoint)) return;
      if (dpoint.type !== 'bar') {
        return;
      }

      if (
        props.selectedSegment &&
        props.selectedSegment.index !== dpoint.index
      ) {
        // Fade the bars of the buckets that are not selected so the selected
        // bucket stands out, while leaving the selected bars at their natural
        // width and per-account color.
        dpoint.element.addClass('ct-bar-faded');
      }

      if (props.selectedSegment?.index === dpoint.index) {
        // The value labels are only shown for the selected date, where one is
        // drawn for each account's bar so every account's contribution is
        // visible. The label is centered over the middle of its bar segment so
        // that, with the bars stacked, lower segments' labels are not hidden
        // behind the segment above them. A zero bar means there were no
        // transactions, so we leave it unlabeled.
        const value = dpoint.value.y;
        if (value !== 0) {
          const label = new Chartist.Svg(
            'text',
            {
              x: dpoint.x1,
              y: (dpoint.y1 + dpoint.y2) / 2,
              'text-anchor': 'middle',
              'dominant-baseline': 'middle',
            },
            'ct-bar-label',
          );
          label.text(formatChartValue(value, props.currencySymbol));
          dpoint.group.append(label);
        }
      }
      const node = dpoint.element.getNode();
      const onSelect = (): void => {
        if (props.selectedSegment?.index === dpoint.index) {
          props.setSelectedSegment(null);
          return;
        }
        props.setSelectedSegment(
          makePeriodSegment(
            dpoint.index,
            periods[dpoint.index],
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
      type="Bar"
      listener={listener}
    />
  );
};

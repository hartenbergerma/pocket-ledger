import {
  getNetWorthAccounts,
  makeNetWorthData,
  visibleChartBuckets,
} from '../balance-utils';
import {
  Interval,
  makeAxisTicks,
  makeBucketNames,
  makeChartLabelFormatter,
} from '../date-utils';
import { TransactionCache } from '../parser';
import {
  addHitTarget,
  alignYAxisLabel,
  ChartSegment,
  formatChartValue,
  formatExactValue,
  makeChartSegment,
  makeStartingBalanceSegment,
  splitXAxisLabel,
  useStableListener,
  useYAxisOffset,
} from './chartInteraction';
import Chartist, { ILineChartOptions } from 'chartist';
import type { Moment } from 'moment';
import React from 'react';
import ChartistGraph from 'react-chartist';
import styled from 'styled-components';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Heading places the "Net Worth" title and its "Assets minus liabilities"
 * description on the same line. The description keeps its regular (non-heading)
 * text size and is baseline-aligned with the title.
 */
const Heading = styled.div`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
`;

const Chart = styled.div`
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

  /*
  Restore Chartist's intended right-alignment for y-axis labels. Obsidian's
  global CSS overrides the Chartist-bundled .ct-label.ct-vertical.ct-start
  rule, making labels left-aligned so they spill into the plot area. Scoping
  this rule inside the styled-component class raises its specificity above any
  single-class selector in the theme. !important is needed only as a fallback
  against theme rules that already use it.
  */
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

  .ct-point-selected {
    stroke: var(--interactive-accent);
    stroke-width: 14px;
  }

  .ct-point-label {
    fill: var(--text-normal);
    font-size: 0.7rem;
    /* Halo in the background color so the value stays legible over the line
    and grid. See AccountVisualization for details. */
    paint-order: stroke;
    stroke: var(--background-primary);
    stroke-width: 3px;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
`;

export const NetWorthVisualization: React.FC<{
  dailyAccountBalanceMap: Map<string, Map<string, number>>;
  startDate: Moment;
  endDate: Moment;
  interval: Interval;
  txCache: TransactionCache;
  currencySymbol: string;
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  const dateBuckets = makeBucketNames(
    props.interval,
    props.startDate,
    props.endDate,
  );
  const netWorthAccounts = React.useMemo(
    () => getNetWorthAccounts(props.txCache),
    [props.txCache],
  );

  // Position each point at its true date on a numeric time axis, dropping the
  // buckets that fall before the first recorded transaction (and starting at
  // the first transaction itself when the range begins earlier). The axis
  // ticks are placed at calendar boundaries independently, so a point on e.g.
  // the 15th sits between two month ticks.
  const visibleBuckets = visibleChartBuckets(
    props.dailyAccountBalanceMap,
    dateBuckets,
  );
  const points = makeNetWorthData(
    props.dailyAccountBalanceMap,
    visibleBuckets,
    netWorthAccounts,
  ).map((d, i) => ({
    x: window.moment(visibleBuckets[i]).valueOf(),
    y: d.y,
  }));
  const ticks = makeAxisTicks(
    props.interval,
    props.startDate,
    props.endDate,
    dateBuckets,
  );

  const data = {
    series: [points],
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
      // Compact labels (e.g. "€12k") keep the measured gutter narrow.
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
        // Show the exact value above the selected node, on the graph itself.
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
    <>
      <Heading>
        <h2>Net Worth</h2>
        <i>Assets minus liabilities</i>
      </Heading>

      <Chart
        onClick={(e) => {
          // Clicking a point toggles its own selection (handled on the element
          // itself); a click on any empty part of the chart clears it.
          const target = e.target as Element;
          if (target.closest('.ct-point, .ct-point-label, .ct-hit-target')) {
            return;
          }
          props.setSelectedSegment(null);
        }}
      >
        <ChartistGraph
          data={data}
          options={options}
          type="Line"
          listener={listener}
        />
      </Chart>
    </>
  );
};

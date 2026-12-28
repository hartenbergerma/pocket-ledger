import {
  getNetWorthAccounts,
  linesValueRange,
  makeNetWorthData,
} from '../balance-utils';
import { makeIntervalPeriods } from '../date-utils';
import { TransactionCache } from '../parser';
import { drawCalendarAxis } from './calendarAxis';
import { ChartHeading, IntervalChoice } from './ChartHeading';
import {
  addPeriodTargets,
  alignYAxisLabel,
  ChartSegment,
  ChartSvg,
  formatChartValue,
  formatExactValue,
  lineWidth,
  makePeriodPoints,
  makePeriodSegment,
  NET_WORTH_CLASS,
  periodAxis,
  periodCenter,
  pointSize,
  useStableListener,
  useYAxisOffset,
} from './chartInteraction';
import type { ILineChartOptions } from 'chartist';
import type { Moment } from 'moment';
import React from 'react';
import ChartistGraph from 'react-chartist';
import styled from 'styled-components';

const Chart = styled.div<{ $selected: boolean }>`
  /* With a selection, a click anywhere on the chart clears it. */
  ${({ $selected }) => ($selected ? 'cursor: pointer;' : '')}

  .ct-label {
    color: var(--text-muted);
  }

  /* The x-axis may reach a little below the SVG boundary. */
  svg {
    display: block;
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
  intervalChoice: IntervalChoice;
  txCache: TransactionCache;
  currencySymbol: string;
  selectedSegment: ChartSegment | null;
  setSelectedSegment: (segment: ChartSegment | null) => void;
}> = (props): JSX.Element => {
  const { interval } = props.intervalChoice;
  // One point per calendar-aligned period, right above the period's label: the
  // net worth at its end.
  const periods = makeIntervalPeriods(interval, props.startDate, props.endDate);
  const netWorthAccounts = React.useMemo(
    () => getNetWorthAccounts(props.txCache),
    [props.txCache],
  );

  const points = makeNetWorthData(
    props.dailyAccountBalanceMap,
    periods,
    netWorthAccounts,
  );

  const data = {
    series: [{ className: NET_WORTH_CLASS, data: makePeriodPoints(points) }],
  };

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
    axisX: periodAxis(periods.length),
  };

  const selected = props.selectedSegment?.index;
  const onSelect = (index: number): void =>
    props.setSelectedSegment(
      selected !== undefined
        ? null
        : makePeriodSegment(
            index,
            periods[index],
            points[index].y ?? 0,
            interval,
          ),
    );

  const listener = useStableListener({
    created: (chart) => {
      yAxis.onCreated(chart);
      const drawAxis = (highlighted?: number): void =>
        drawCalendarAxis(chart, periods, interval, highlighted);
      drawAxis(selected);
      addPeriodTargets(
        chart,
        periods.map((_, index) => {
          const value = linesValueRange([points], index);
          // A period without recorded data has nothing to select.
          return (
            value && {
              ...value,
              onClick: () => onSelect(index),
              onHover: (hovering) => drawAxis(hovering ? index : selected),
            }
          );
        }),
      );
      // The exact value above the selected point, on top of the other points.
      const { svg, chartRect, axisY } = chart;
      const value = selected === undefined ? null : points[selected].y;
      if (selected === undefined || value === null) return;
      if (!svg || !chartRect || !axisY) return;
      const label = svg
        .elem(
          'text',
          {
            y: chartRect.y1 - axisY.projectValue(value) - 12,
            'text-anchor': 'middle',
          },
          'ct-point-label',
        )
        .text(formatExactValue(value, props.currencySymbol));
      const half =
        ((label as ChartSvg).getNode() as SVGTextElement).getBBox().width / 2;
      const center = periodCenter(chartRect, selected, periods.length);
      label.attr({
        x: Math.max(
          chartRect.x1 + half,
          Math.min(chartRect.x2 - half, center),
        ),
      });
    },
    draw: (dpoint) => {
      if (alignYAxisLabel(dpoint)) return;
      if (dpoint.type === 'line') {
        const width = lineWidth(dpoint.chartRect, periods.length);
        dpoint.element.attr({ style: `stroke-width: ${width}px` });
        return;
      }
      if (dpoint.type !== 'point') {
        return;
      }
      // Its place on the axis tells the period, see makePeriodPoints.
      if (selected !== Math.floor(dpoint.value.x ?? -1)) {
        const size = pointSize(dpoint.axisX.chartRect, periods.length);
        dpoint.element.attr({ style: `stroke-width: ${size}px` });
        return;
      }
      dpoint.element.addClass('ct-point-selected');
    },
  });

  return (
    <>
      <ChartHeading
        startDate={props.startDate}
        endDate={props.endDate}
        choice={props.intervalChoice}
        mark="point"
      >
        <h2>Net Worth</h2>
      </ChartHeading>

      <Chart
        $selected={props.selectedSegment !== null}
        onClick={(e) => {
          // Points handle their own clicks (see onSelect); a click anywhere
          // else on the chart clears the selection too.
          const target = e.target as Element;
          if (target.closest('.ct-point, .ct-hit-target')) {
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

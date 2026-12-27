import { Interval, IntervalPeriod } from '../date-utils';
import Chartist, { IChartistSvg } from 'chartist';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';

/**
 * A ChartSegment represents a single clicked point (line chart) or bar (bar
 * chart) on a dashboard chart. It carries the date window that the segment
 * covers so that the transaction list below the chart can be narrowed to only
 * the transactions which occurred during that segment (e.g. the transactions
 * responsible for a particular dip or rise).
 */
export interface ChartSegment {
  /** Index of the clicked point/bar within the chart's date buckets. */
  index: number;
  /** Inclusive lower bound of the transactions belonging to this segment. */
  filterStart: Moment;
  /** Inclusive upper bound of the transactions belonging to this segment. */
  filterEnd: Moment;
  /** The value of the point/bar that was clicked. */
  value: number;
  /** A human readable label for the segment, e.g. "KW15 (23.03.-29.03.26)". */
  label: string;
}

/**
 * formatSegmentLabel builds the human readable label shown above the
 * transaction list for a selected segment. The format depends on the interval:
 *  - day:   the date itself, e.g. "23.03.26".
 *  - week:  the calendar week and date range, e.g. "KW15 (23.03.-29.03.26)".
 *  - month: the month name and date range, e.g. "March (01.03.-31.03.26)".
 */
export const formatSegmentLabel = (
  filterStart: Moment,
  filterEnd: Moment,
  interval: Interval,
): string => {
  const range = `${filterStart.format('DD.MM.')}-${filterEnd.format(
    'DD.MM.YY',
  )}`;
  switch (interval) {
    case 'day':
      return filterEnd.format('DD.MM.YY');
    case 'week':
      return `KW${filterEnd.isoWeek()} (${range})`;
    case 'month':
      return `${filterEnd.format('MMMM')} (${range})`;
  }
};

/**
 * makeStartingBalanceSegment builds the ChartSegment for the first point of a
 * balance line chart. That point does not represent a full interval — it sits
 * wherever the selected date range (or the recorded data) begins, which for
 * week/month intervals is usually not a calendar boundary. Labeling it like
 * the other points would produce a degenerate range such as "21.08.-21.08.25",
 * so it is presented as the starting balance on that date instead. This holds
 * for every date range mode (last month, last year, all time, custom). The
 * transaction filter covers just that opening day.
 */
export const makeStartingBalanceSegment = (
  bucket: string,
  value: number,
): ChartSegment => {
  const date = window.moment(bucket);
  return {
    index: 0,
    filterStart: date,
    filterEnd: date.clone(),
    value,
    label: `Starting balance (${date.format('DD.MM.YY')})`,
  };
};

/**
 * makeChartSegment builds a ChartSegment for the bucket at the provided index.
 * The transactions belonging to the segment are those which occurred strictly
 * after the previous boundary, up to and including the bucket date. This means
 * clicking a point or bar selects exactly the transactions which caused the
 * change leading up to that point.
 */
export const makeChartSegment = (
  buckets: string[],
  index: number,
  previousBoundary: Moment,
  value: number,
  interval: Interval,
): ChartSegment => {
  let filterEnd = window.moment(buckets[index]);
  let filterStart = previousBoundary.clone().add(1, 'day');
  if (interval === 'month' && index > 0) {
    if (filterEnd.date() === 1) {
      // Bucket lands on the 1st: it represents the complete preceding calendar
      // month, so shift the window back to 1st–last of that month.
      filterEnd = filterEnd.clone().subtract(1, 'day');
      filterStart = filterEnd.clone().startOf('month');
    } else {
      // Partial month at the end of the range: show from the 1st of that month.
      filterStart = filterEnd.clone().startOf('month');
    }
  }
  return {
    index,
    filterStart,
    filterEnd,
    value,
    label: formatSegmentLabel(filterStart, filterEnd, interval),
  };
};

/**
 * makePeriodSegment builds the ChartSegment for a profit-and-loss bar. Each
 * bar covers exactly one calendar-aligned period (see makeIntervalPeriods), so
 * the transaction filter matches the period bounds directly.
 */
export const makePeriodSegment = (
  index: number,
  period: IntervalPeriod,
  value: number,
  interval: Interval,
): ChartSegment => ({
  index,
  filterStart: period.start.clone(),
  filterEnd: period.end.clone(),
  value,
  label: formatSegmentLabel(period.start, period.end, interval),
});

/** A Chartist SVG wrapper. @types/chartist leaves out getNode(). */
export type ChartSvg = IChartistSvg & { getNode(): Element };

interface ChartDrawBase {
  element: ChartSvg;
  group: ChartSvg;
  index: number;
}

/** An axis label being drawn. */
export interface ChartLabelDraw extends ChartDrawBase {
  type: 'label';
  axis: { units: { pos: 'x' | 'y' } };
  text: string | number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A line chart point being drawn. Chartist draws points only for values it
 * has, so `value.y` is always set.
 */
export interface ChartPointDraw extends ChartDrawBase {
  type: 'point';
  x: number;
  y: number;
  value: { x?: number; y: number };
}

/** A bar being drawn; (x1, y1) is its base and (x2, y2) its end. */
export interface ChartBarDraw extends ChartDrawBase {
  type: 'bar';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  value: { x?: number; y: number };
  chartRect: { x1: number; y1: number; x2: number; y2: number };
}

/** Everything else Chartist draws, which the charts leave alone. */
export interface ChartOtherDraw {
  type: 'grid' | 'gridBackground' | 'line' | 'area';
}

/**
 * ChartDrawEvent is what Chartist passes to a `draw` listener, narrowed by
 * `type`. Only the fields the dashboard charts use are listed.
 */
export type ChartDrawEvent =
  ChartLabelDraw | ChartPointDraw | ChartBarDraw | ChartOtherDraw;

/** What Chartist passes to a `created` listener (the fields used here). */
export interface ChartCreatedEvent {
  svg?: ChartSvg;
  chartRect?: { x1: number; y1: number; x2: number; y2: number };
  axisY?: {
    /** The distance of a value from the bottom of the chart, in pixels. */
    projectValue(value: number): number;
  };
}

/**
 * useStableListener wraps Chartist event handlers so that the object passed to
 * react-chartist keeps a stable identity (react-chartist only binds the
 * listeners once, when the chart is created) while always invoking the most
 * recent version of each handler. Without this, the handlers would capture
 * stale props/state from the render in which the chart was first created.
 */
export const useStableListener = (handlers: {
  draw: (data: ChartDrawEvent) => void;
  created?: (data: ChartCreatedEvent) => void;
}): {
  draw: (data: ChartDrawEvent) => void;
  created: (data: ChartCreatedEvent) => void;
} => {
  const ref = React.useRef(handlers);
  ref.current = handlers;
  return React.useMemo(
    () => ({
      draw: (data: ChartDrawEvent) => ref.current.draw(data),
      created: (data: ChartCreatedEvent) => ref.current.created?.(data),
    }),
    [],
  );
};

/**
 * formatChartValue formats a value for display directly on a chart (e.g. a bar
 * label) using a compact notation so it does not overflow the available space.
 */
export const formatChartValue = (value: number, symbol: string): string => {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  let body: string;
  if (abs >= 1_000_000) {
    body = `${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  } else if (abs >= 1_000) {
    body = `${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  } else {
    body = abs.toFixed(0);
  }
  return `${sign}${symbol}${body}`;
};

/**
 * splitXAxisLabel intercepts a Chartist x-axis label draw event and replaces
 * the single-line label with two lines, breaking before the last space (e.g.
 * the day number for days, or the year for months). It also centers the label
 * on its tick. Returns true when the event was an x-axis label (so callers can
 * short-circuit further processing).
 *
 * Chartist renders axis labels as either:
 *  - a <foreignObject> wrapping an HTML <span> (modern Electron/Chromium,
 *    where document.implementation.hasFeature always returns true), or
 *  - a plain SVG <text> element (older environments).
 *
 * Centering differs by chart type. For line charts (FixedScaleAxis) the label
 * box's left edge sits on the tick, so we shift the content left by half its
 * width (translateX(-50%)) to center it. For bar charts (StepAxis) the box
 * already brackets the bar, so centering the text within the box is enough.
 */
export const splitXAxisLabel = (dpoint: ChartDrawEvent): boolean => {
  if (dpoint.type !== 'label') return false;
  if (dpoint.axis.units.pos !== 'x') return false;

  const text = String(dpoint.text);
  const spaceIdx = text.lastIndexOf(' ');
  if (spaceIdx < 0) return false;

  const top = text.slice(0, spaceIdx);
  const bottom = text.slice(spaceIdx + 1);
  const el = dpoint.element.getNode();
  const nodeName = el.nodeName.toLowerCase();

  if (nodeName === 'foreignobject') {
    // The label content is the <span> child of the foreignObject. Replace its
    // text with two lines and center it on the tick.
    const content = el.firstElementChild;
    if (content) {
      content.textContent = '';
      content.appendText(top);
      content.createEl('br');
      content.appendText(bottom);
      // Centered on its tick by .ledger-two-line-label in styles.css; only
      // line charts need the half-width shift (see doc comment above).
      content.classList.add('ledger-two-line-label');
      content.classList.toggle(
        'ledger-two-line-label-shift',
        el.closest('.ct-chart-line') !== null,
      );
    }
    return true;
  }

  if (nodeName === 'text') {
    // Plain SVG <text>: replace content with two <tspan> children, centered on
    // the tick via text-anchor.
    const x = el.getAttribute('x') ?? '0';
    el.setAttribute('text-anchor', 'middle');
    el.textContent = '';
    const addTspan = (label: string, dy: string): void => {
      el.createSvg('tspan', { attr: { x, dy } }).textContent = label;
    };
    // Shift the first line up and the second down so the pair is centered
    // where the original single-line label would have been.
    addTspan(top, '-0.5em');
    addTspan(bottom, '1.2em');
    return true;
  }

  return false;
};

/** Height of the re-anchored y-axis label box, centered on its tick. */
const Y_LABEL_HEIGHT = 20;

/**
 * alignYAxisLabel intercepts a Chartist y-axis label draw event and fixes the
 * label's placement so it is vertically centered on its tick and right-aligned
 * in the gutter to the left of the plot area.
 *
 * Vertical: Chartist hands each y-axis label a box whose BOTTOM edge sits on
 * the tick and whose height stretches all the way to the tick above (and an
 * arbitrary 30px for the topmost label). Any CSS alignment within that box
 * therefore lands the text somewhere between ticks — by a different distance
 * per label. The box is re-anchored here as a fixed-height strip centered on
 * the tick so the text always lines up with its grid line.
 *
 * Horizontal: the box's right edge sits 10px left of the plot, and the label
 * is supposed to be right-aligned within it by Chartist's shipped CSS. In
 * Obsidian that rule can be overridden by theme or core CSS, leaving the label
 * left-aligned so it spills rightward into the plot (the foreignObject is
 * created with overflow:visible). Re-applying the alignment as inline styles
 * restores the intended layout regardless of the active theme.
 *
 * Returns true when the event was a y-axis label so callers can short-circuit
 * further processing.
 */
export const alignYAxisLabel = (dpoint: ChartDrawEvent): boolean => {
  if (dpoint.type !== 'label') return false;
  if (dpoint.axis.units.pos !== 'y') return false;

  const el = dpoint.element.getNode();
  const nodeName = el.nodeName.toLowerCase();

  if (nodeName === 'foreignobject') {
    // Center a fixed-height box on the tick (which is at the bottom edge of
    // the box Chartist created).
    const tickY = dpoint.y + dpoint.height;
    el.setAttribute('y', String(tickY - Y_LABEL_HEIGHT / 2));
    el.setAttribute('height', String(Y_LABEL_HEIGHT));

    // The label content is the <span> child of the foreignObject. Right-align
    // it within its (offset-wide) box so it hugs the left edge of the plot.
    // The alignment comes from .ledger-y-axis-label in styles.css.
    const content = el.firstElementChild as HTMLElement | null;
    if (content) {
      content.style.height = `${Y_LABEL_HEIGHT}px`;
      content.classList.add('ledger-y-axis-label');
    }
    return true;
  }

  if (nodeName === 'text') {
    // Plain SVG <text>: anchor at the end so the text grows left from its x,
    // and shift the baseline down so the text centers on the tick instead of
    // sitting on top of it.
    el.setAttribute('text-anchor', 'end');
    el.setAttribute('dy', '0.32em');
    return true;
  }

  return false;
};

/**
 * useYAxisOffset adapts the width of the y-axis label gutter to the labels
 * actually rendered.
 *
 * Chartist reserves a fixed-width gutter (`axisY.offset`) left of the plot and
 * gives each label a box 10px narrower than it. With a hardcoded offset, wide
 * labels (e.g. "-€12.5k") overflow into the plot area, while narrow labels
 * leave the chart needlessly indented. This hook measures the rendered labels
 * on every `created` event and feeds the exact required gutter width back into
 * the chart options, so the labels always fit just left of the plot and the
 * plot sits as far left as possible. Label widths do not depend on the gutter
 * width, so this converges after at most one re-render.
 */
export const useYAxisOffset = (): {
  offset: number;
  onCreated: (data: ChartCreatedEvent) => void;
} => {
  const [offset, setOffset] = React.useState(50);
  const offsetRef = React.useRef(offset);
  offsetRef.current = offset;
  const mountedRef = React.useRef(true);
  React.useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const onCreated = React.useCallback((data: ChartCreatedEvent) => {
    const svg = data.svg?.getNode();
    if (!svg) return;

    let maxWidth = 0;
    svg.querySelectorAll('.ct-label.ct-vertical').forEach((label) => {
      let width = 0;
      if (label.instanceOf(SVGGraphicsElement)) {
        width = label.getBBox().width;
      } else {
        // HTML <span> inside a foreignObject: measure the text itself rather
        // than the span, whose width is fixed to the current gutter width.
        const range = label.doc.createRange();
        range.selectNodeContents(label);
        width = range.getBoundingClientRect().width;
      }
      maxWidth = Math.max(maxWidth, width);
    });
    if (maxWidth <= 0) return; // Chart not attached/visible; nothing to measure.

    // 10px is the gap Chartist keeps between the label box and the plot; add a
    // couple of pixels of slack against subpixel rounding.
    const required = Math.ceil(maxWidth) + 12;
    if (required !== offsetRef.current) {
      // Chartist emits 'created' while still inside its initialization
      // timeout, and chart.update() calls made during that window (as the
      // re-render would) are silently ignored. Defer the state update one tick
      // so the chart is ready to pick it up.
      window.setTimeout(() => {
        if (mountedRef.current && required !== offsetRef.current) {
          setOffset(required);
        }
      }, 0);
    }
  }, []);

  return { offset, onCreated };
};

/**
 * formatExactValue formats a value with full precision and thousands
 * separators, used for the highlighted value of a selected segment.
 */
export const formatExactValue = (value: number, symbol: string): string => {
  const sign = value < 0 ? '-' : '';
  const body = Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${body}`;
};

/**
 * addHitTarget adds an invisible, enlarged click target to a drawn chart
 * element so small points/bars are easy to hit with a finger. The target is a
 * transparent wide stroke (a dot for points, a full-height column for bars)
 * placed in the same group, and it shares the element's click handler.
 */
export const addHitTarget = (
  dpoint: ChartPointDraw | ChartBarDraw,
  onClick: () => void,
): void => {
  const size = Platform.isMobile ? 36 : 22;
  const kind = dpoint.type;
  const attrs =
    dpoint.type === 'point'
      ? { x1: dpoint.x, y1: dpoint.y, x2: dpoint.x + 0.01, y2: dpoint.y }
      : {
          x1: dpoint.x1,
          y1: dpoint.chartRect.y1,
          x2: dpoint.x1,
          y2: dpoint.chartRect.y2,
        };
  const hit = new Chartist.Svg(
    'line',
    {
      ...attrs,
      style: `stroke:transparent;stroke-width:${size}px;stroke-linecap:${
        kind === 'point' ? 'round' : 'butt'
      };pointer-events:stroke;cursor:pointer`,
    },
    'ct-hit-target',
  );
  (hit as ChartSvg).getNode().addEventListener('click', onClick);
  dpoint.group.append(hit);
};

/**
 * The parts of the dashboard tour (see Tour.tsx) that need no page: which
 * step comes next, and where the card goes.
 */

import { MAX_LIST_HEIGHT, MIN_LIST_WIDTH } from './suggest-items';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The part of the screen the user can see. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Placement =
  'below' | 'above' | 'right' | 'left' | 'over' | 'center';

export interface CardPosition {
  left: number;
  top: number;
  width: number;
  placement: Placement;
}

/** Space kept between the card and the edges of the visible area. */
export const MARGIN = 12;

/** Space between the card and the element it points at. */
export const GAP = 12;

/** The collapsed card's largest width, on tablets. */
export const BAR_MAX_WIDTH = 480;

/** The top kept free for Obsidian's header where it cannot be measured. */
export const HEADER_FALLBACK = 56;

/** Obsidian's header is taken for one only if it is at most this tall. */
const HEADER_MAX_HEIGHT = 120;

/**
 * stepAfter returns the index of the first step after `from`, going in
 * direction `dir`, that applies right now; null when there is none.
 */
export const stepAfter = (
  steps: { applies?: () => boolean }[],
  from: number,
  dir: 1 | -1,
): number | null => {
  for (let i = from + dir; i >= 0 && i < steps.length; i += dir) {
    const applies = steps[i].applies;
    if (!applies || applies()) {
      return i;
    }
  }
  return null;
};

/** unionRect returns the smallest rectangle containing all of `rects`. */
export const unionRect = (rects: Rect[]): Rect | null => {
  if (rects.length === 0) {
    return null;
  }
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.left + r.width));
  const bottom = Math.max(...rects.map((r) => r.top + r.height));
  return { left, top, width: right - left, height: bottom - top };
};

const near = (a: Rect, b: Rect, gap: number): boolean =>
  a.left <= b.left + b.width + gap &&
  b.left <= a.left + a.width + gap &&
  a.top <= b.top + b.height + gap &&
  b.top <= a.top + a.height + gap;

/**
 * mergeRects joins rectangles that overlap, touch or are at most `gap` apart
 * into the rectangle that contains them, so that elements side by side (such
 * as two buttons in the sidebar) get one highlight rather than two crossing
 * ones.
 */
export const mergeRects = (rects: Rect[], gap = 0): Rect[] => {
  const merged = [...rects];
  for (let i = 0; i < merged.length; i++) {
    for (let j = i + 1; j < merged.length; j++) {
      if (near(merged[i], merged[j], gap)) {
        merged[i] = unionRect([merged[i], merged[j]]) as Rect;
        merged.splice(j, 1);
        // The larger rectangle may now touch one checked before.
        j = i;
      }
    }
  }
  return merged;
};

/** Whether `rect` is at least partly inside `area`. */
export const intersects = (rect: Rect, area: Area): boolean =>
  rect.left < area.right &&
  rect.left + rect.width > area.left &&
  rect.top < area.bottom &&
  rect.top + rect.height > area.top;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)));

const DEFAULT_ORDER: Placement[] = ['below', 'above', 'right', 'left'];

/**
 * placeCard positions a card of `size` next to `target` inside `area`:
 * below it, else above, else beside it (or first on the `prefer`red side),
 * else over it at the far edge of the area. Without a target (or with one out
 * of sight) the card is centred.
 *
 * `compact` is for phones: the card spans the area's width and goes only
 * above or below the target, so it never covers a field being typed in
 * unless there is no room at all.
 *
 * `screen` is where a target counts as in sight, if that is more than the
 * `area` the card may use: a button in Obsidian's header, say.
 */
export const placeCard = (
  target: Rect | null,
  size: Size,
  area: Area,
  compact: boolean,
  prefer?: 'below' | 'above' | 'right' | 'left',
  screen: Area = area,
): CardPosition => {
  const areaWidth = area.right - area.left;
  const width = compact
    ? areaWidth - 2 * MARGIN
    : Math.min(size.width, areaWidth - 2 * MARGIN);
  const height = size.height;
  const minLeft = area.left + MARGIN;
  const maxLeft = area.right - MARGIN - width;
  const minTop = area.top + MARGIN;
  const maxTop = area.bottom - MARGIN - height;

  if (!target || !intersects(target, screen)) {
    return {
      left: compact
        ? minLeft
        : clamp(area.left + (areaWidth - width) / 2, minLeft, maxLeft),
      top: clamp(
        area.top + (area.bottom - area.top - height) / 2,
        minTop,
        maxTop,
      ),
      width,
      placement: 'center',
    };
  }

  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const alignedLeft = compact ? minLeft : clamp(target.left, minLeft, maxLeft);
  const alignedTop = clamp(target.top, minTop, maxTop);
  const topBelow = Math.max(targetBottom + GAP, minTop);
  const topAbove = Math.min(target.top - GAP - height, maxTop);

  const tryPlace = (placement: Placement): CardPosition | null => {
    switch (placement) {
      case 'below':
        return topBelow + height <= area.bottom - MARGIN
          ? { left: alignedLeft, top: topBelow, width, placement }
          : null;
      case 'above':
        return topAbove >= minTop
          ? { left: alignedLeft, top: topAbove, width, placement }
          : null;
      case 'right':
        return !compact && targetRight + GAP + width <= area.right - MARGIN
          ? { left: targetRight + GAP, top: alignedTop, width, placement }
          : null;
      case 'left':
        return !compact && target.left - GAP - width >= area.left + MARGIN
          ? {
              left: target.left - GAP - width,
              top: alignedTop,
              width,
              placement,
            }
          : null;
      default:
        return null;
    }
  };
  const order: Placement[] = prefer
    ? [prefer, ...DEFAULT_ORDER.filter((p) => p !== prefer)]
    : DEFAULT_ORDER;
  for (const placement of order) {
    const position = tryPlace(placement);
    if (position) {
      return position;
    }
  }

  // No room anywhere: cover the target's smaller half, at the area's edge.
  const roomBelow = area.bottom - targetBottom;
  const roomAbove = target.top - area.top;
  return {
    left: compact
      ? minLeft
      : clamp(area.left + (areaWidth - width) / 2, minLeft, maxLeft),
    top: roomBelow >= roomAbove ? maxTop : minTop,
    width,
    placement: 'over',
  };
};

/**
 * cardArea is the part of `screen` a card may use on phones and tablets: below
 * Obsidian's header and above its navigation bar. Obsidian may draw both above
 * the page, where they would cover the card. `header` and `navbar` are where
 * the page has them, null if it has none. A header that is not where one
 * should be is not trusted: a fixed height is kept free instead.
 */
export const cardArea = (
  screen: Area,
  header: Rect | null,
  navbar: Rect | null,
): Area => {
  const middle = (screen.top + screen.bottom) / 2;
  const headerBottom = header ? header.top + header.height : 0;
  const top =
    header &&
    header.height <= HEADER_MAX_HEIGHT &&
    headerBottom > screen.top &&
    headerBottom < middle
      ? headerBottom
      : screen.top + HEADER_FALLBACK;
  const bottom =
    navbar && navbar.top > middle
      ? Math.min(screen.bottom, navbar.top)
      : screen.bottom;
  return { ...screen, top, bottom };
};

/**
 * barPosition is where the collapsed card goes: at the top of the area, across
 * a phone's screen, or in the middle of a tablet's.
 */
export const barPosition = (area: Area, compact: boolean): CardPosition => {
  const room = area.right - area.left - 2 * MARGIN;
  const width = compact ? room : Math.min(room, BAR_MAX_WIDTH);
  return {
    left: area.left + MARGIN + (room - width) / 2,
    top: area.top + MARGIN,
    width,
    placement: 'over',
  };
};

/** Space around the suggestion list (see TextSuggest). */
const LIST_GAP = 6;

/**
 * leavesRoomForList tells whether the suggestions of a field at `field` still
 * have enough room in `area` with the card at `card`: the list's full height,
 * or as much as it would have without the card.
 */
export const leavesRoomForList = (
  field: Rect,
  card: Rect,
  area: Area,
): boolean => {
  const width = Math.max(field.width, MIN_LIST_WIDTH);
  const left = clamp(field.left, area.left, area.right - width);
  if (card.left >= left + width || card.left + card.width <= left) {
    return true;
  }
  const fieldBottom = field.top + field.height;
  const cardBottom = card.top + card.height;
  const room = (top: number, bottom: number): number =>
    Math.max(bottom - fieldBottom, field.top - top) - LIST_GAP;
  const without = room(area.top, area.bottom);
  const withCard = room(
    cardBottom <= field.top ? Math.max(area.top, cardBottom) : area.top,
    card.top >= fieldBottom ? Math.min(area.bottom, card.top) : area.bottom,
  );
  return withCard >= Math.min(MAX_LIST_HEIGHT, without);
};

/**
 * shiftToFit returns how far `target` has to move (down: positive, up:
 * negative) for a card of `height` to fit above or below it inside `area`,
 * taking the shorter way; null when the two cannot both fit. For phones,
 * where the keyboard can leave too little room around a field.
 */
export const shiftToFit = (
  target: Rect,
  height: number,
  area: Area,
): number | null => {
  const needed = target.height + GAP + height + 2 * MARGIN;
  if (needed > area.bottom - area.top) {
    return null;
  }
  // Card above: the target's top must clear the card.
  const down = area.top + MARGIN + height + GAP - target.top;
  // Card below: the card's bottom must stay inside the area.
  const up = target.top + target.height + GAP + height - (area.bottom - MARGIN);
  if (down <= 0 || up <= 0) {
    return 0; // It fits already.
  }
  return down <= up ? down : -up;
};

/**
 * roundedRectPath returns an SVG path for a rectangle with rounded corners,
 * drawn clockwise, for cutting holes into the tour's dimmed backdrop.
 */
export const roundedRectPath = (r: Rect, radius: number): string => {
  const rad = Math.max(0, Math.min(radius, r.width / 2, r.height / 2));
  const { left: x, top: y, width: w, height: h } = r;
  return [
    `M${x + rad},${y}`,
    `H${x + w - rad}`,
    `A${rad},${rad} 0 0 1 ${x + w},${y + rad}`,
    `V${y + h - rad}`,
    `A${rad},${rad} 0 0 1 ${x + w - rad},${y + h}`,
    `H${x + rad}`,
    `A${rad},${rad} 0 0 1 ${x},${y + h - rad}`,
    `V${y + rad}`,
    `A${rad},${rad} 0 0 1 ${x + rad},${y}`,
    'Z',
  ].join(' ');
};

import {
  Area,
  intersects,
  placeCard,
  Rect,
  roundedRectPath,
  shiftToFit,
  Size,
  stepAfter,
  unionRect,
} from './tour-engine';
import { scrollParent, visibleBounds } from './viewport';
import { setIcon } from 'obsidian';
import React from 'react';

/**
 * TourStep is one card of the tour. Steps point at parts of the page that come
 * and go (the add form, the raw file view), so each says when it applies and,
 * if the user moves the tour on by doing the thing it asks, when it is done.
 */
export interface TourStep {
  id: string;
  title: string;
  body: React.ReactNode | (() => React.ReactNode);
  /** The elements to highlight. None (or none on screen): no highlight. */
  targets?: () => HTMLElement[];
  /** Whether the step applies right now; the tour skips it when it does not. */
  applies?: () => boolean;
  /** Once this holds, the tour moves on by itself. */
  doneWhen?: () => boolean;
  /**
   * The main button. Defaults to "Next" (or "Done" on the last step); `run`
   * does something instead of moving on (the step's doneWhen then moves on).
   * null: no button, `hint` says what to do instead.
   */
  action?: { label: string; run?: () => void } | null;
  hint?: string;
  /** Hide the Back button (e.g. where going back would bounce forward again). */
  noBack?: boolean;
  /** Left out of the step count (steps that only sometimes apply). */
  uncounted?: boolean;
  /** Where the card goes first if it fits (default: below the target). */
  prefer?: 'below' | 'above' | 'right' | 'left';
}

/** How often the tour looks at the page, in ms. */
const POLL = 120;
/** A step that stops applying is left after this many looks in a row. */
const MISSES_BEFORE_LEAVING = 3;
/** The page counts as settled after this many looks without a change. */
const LOOKS_UNTIL_SETTLED = 3;
/** The highlight sits this far outside the highlighted element. */
const RING_PADDING = 4;
const RING_RADIUS = 8;
/** The card's width on larger screens; on phones it spans the screen. */
const CARD_WIDTH = 340;

const isRenderFunction = (
  body: TourStep['body'],
): body is () => React.ReactNode => typeof body === 'function';

const isShown = (el: HTMLElement): boolean => {
  if (!el.isConnected) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/**
 * typingField returns the text field the user is typing in, if it is inside
 * one of `targets`.
 */
const typingField = (
  doc: Document,
  targets: HTMLElement[],
): HTMLElement | null => {
  const active = doc.activeElement;
  if (
    !active?.instanceOf(HTMLElement) ||
    !active.matches('input, textarea, [contenteditable="true"]')
  ) {
    return null;
  }
  return targets.some((t) => t.contains(active)) ? active : null;
};

const toRect = (r: DOMRect): Rect => ({
  left: r.left - RING_PADDING,
  top: r.top - RING_PADDING,
  width: r.width + 2 * RING_PADDING,
  height: r.height + 2 * RING_PADDING,
});

const cssPx = (doc: Document, name: string): number => {
  const n = parseFloat(getComputedStyle(doc.body).getPropertyValue(name));
  return Number.isNaN(n) ? 0 : n;
};

/**
 * visibleArea is the part of the window the card may use: above the
 * on-screen keyboard and, on phones, clear of the status bar and the home
 * indicator.
 */
const visibleArea = (doc: Document, win: Window): Area => {
  const bounds = visibleBounds();
  return {
    left: 0,
    top: bounds.top + cssPx(doc, '--safe-area-inset-top'),
    right: win.innerWidth,
    bottom: Math.min(
      bounds.bottom,
      win.innerHeight - cssPx(doc, '--safe-area-inset-bottom'),
    ),
  };
};

/**
 * Tour shows the steps one at a time: a card with the step's text, a ring
 * around what it is about, and the rest of the page dimmed. The page stays
 * usable underneath (the backdrop lets clicks through), so a step can ask
 * the user to try something and move on once they have.
 */
export const Tour: React.FC<{
  steps: TourStep[];
  doc: Document;
  /** completed: the user went through to the end (rather than closing it). */
  onEnd: (completed: boolean) => void;
  /** Show the step count ("2 of 9") in the card's head. Default: true. */
  progress?: boolean;
  /** Offer "Skip tour" on the first step. Default: true. */
  skippable?: boolean;
}> = ({
  steps,
  doc,
  onEnd,
  progress = true,
  skippable = true,
}): JSX.Element => {
  const win = doc.defaultView ?? window;
  // Obsidian switches between its phone and tablet layouts as the window
  // changes size, so look at the page rather than at the device.
  const compact = doc.body.hasClass('is-phone') || win.innerWidth < 500;
  const [index, setIndex] = React.useState(0);
  // Re-render whenever the page moved under the tour.
  const [, setLayoutVersion] = React.useState(0);
  const direction = React.useRef<1 | -1>(1);
  const misses = React.useRef(0);
  const layoutKey = React.useRef('');
  // How many looks in a row found the page unchanged.
  const stableLooks = React.useRef(0);
  const fitRef = React.useRef<(() => void) | null>(null);
  const scrolledFor = React.useRef('');
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  // The card's height at its current width; null until it was measured.
  const [cardHeight, setCardHeight] = React.useState<number | null>(null);

  const step = steps[index];

  const go = React.useCallback(
    (dir: 1 | -1): void => {
      direction.current = dir;
      misses.current = 0;
      const next = stepAfter(steps, index, dir);
      if (next === null) {
        if (dir === 1) {
          onEnd(true);
        }
        return;
      }
      setIndex(next);
    },
    [steps, index, onEnd],
  );

  const targets = (step.targets?.() ?? []).filter(isShown);
  const rects = targets.map((el) => toRect(el.getBoundingClientRect()));
  const area = visibleArea(doc, win);
  // A step whose target is somewhere else (another tab, scrolled away) shows
  // only its card, without dimming the page.
  const wantsTarget = step.targets !== undefined;
  const onScreen = rects.filter((r) => intersects(r, area));
  const dim = !wantsTarget || onScreen.length > 0;

  // Watch the page: leave a step that no longer applies, move on from one
  // that is done, and follow the highlighted elements as they move.
  React.useEffect(() => {
    const look = (): void => {
      if (step.applies && !step.applies()) {
        misses.current += 1;
        if (misses.current >= MISSES_BEFORE_LEAVING) {
          go(direction.current);
        }
        return;
      }
      misses.current = 0;
      if (step.doneWhen?.()) {
        go(1);
        return;
      }
      const now = visibleArea(doc, win);
      const key = JSON.stringify([
        (step.targets?.() ?? [])
          .filter(isShown)
          .map((el) => toRect(el.getBoundingClientRect())),
        now,
        doc.activeElement?.tagName,
        String(doc.activeElement?.className),
      ]);
      if (key !== layoutKey.current) {
        layoutKey.current = key;
        stableLooks.current = 0;
        setLayoutVersion((v) => v + 1);
      } else {
        stableLooks.current += 1;
        if (stableLooks.current === LOOKS_UNTIL_SETTLED) {
          fitRef.current?.();
        }
      }
    };
    const id = win.setInterval(look, POLL);
    return () => win.clearInterval(id);
  }, [step, go, doc, win]);

  // Bring the step's target into view when the step starts.
  React.useEffect(() => {
    const id = win.setTimeout(() => {
      const first = (step.targets?.() ?? []).find(isShown);
      if (!first) {
        return;
      }
      const r = first.getBoundingClientRect();
      const now = visibleArea(doc, win);
      if (r.top < now.top || r.bottom > now.bottom) {
        first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 60);
    return () => win.clearTimeout(id);
  }, [step, doc, win]);

  React.useEffect(() => {
    if (closeRef.current) {
      setIcon(closeRef.current, 'x');
    }
  }, []);

  // The card's height decides where it fits; measure it after every render
  // (its text and width change from step to step).
  React.useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight;
    if (height !== undefined && height !== cardHeight) {
      setCardHeight(height);
    }
  });

  // On a phone, while the user types in a field of the highlighted part, the
  // card keeps clear of that field (the form keeps it in view itself).
  const typing = compact ? typingField(doc, targets) : null;
  const anchor = typing
    ? toRect(typing.getBoundingClientRect())
    : unionRect(onScreen);
  const size: Size | null =
    cardHeight === null ? null : { width: CARD_WIDTH, height: cardHeight };
  const position = size
    ? placeCard(anchor, size, area, compact, step.prefer)
    : null;

  // On a phone with the keyboard up, the card may find no room above or below
  // its target and cover it. Then scroll the page so that both fit, once the
  // page has settled (the form scrolls the focused field into view itself) and
  // only once per step, visible area and focus, so the tour fights neither the
  // form nor the user's own scrolling. The watcher above calls this.
  fitRef.current = (): void => {
    if (
      !compact ||
      typing ||
      !position ||
      position.placement !== 'over' ||
      !size
    ) {
      return;
    }
    const target = unionRect(onScreen);
    const first = targets[0];
    const key = `${index}:${area.top}:${area.bottom}:${String(
      doc.activeElement?.className,
    )}`;
    if (!target || !first || scrolledFor.current === key) {
      return;
    }
    scrolledFor.current = key;
    const shift = shiftToFit(target, size.height, area);
    if (shift) {
      scrollParent(first)?.scrollBy({ top: -shift, behavior: 'smooth' });
    }
  };

  const counted = steps.filter((s) => !s.uncounted).length;
  const number = Math.max(
    1,
    steps.slice(0, index + 1).filter((s) => !s.uncounted).length,
  );
  const last = stepAfter(steps, index, 1) === null;
  const action =
    step.action === undefined ? { label: last ? 'Done' : 'Next' } : step.action;
  const body = isRenderFunction(step.body) ? step.body() : step.body;

  const leftButton =
    index === 0 ? (
      skippable ? (
        <button type="button" onClick={() => onEnd(false)}>
          Skip tour
        </button>
      ) : null
    ) : step.noBack ? null : (
      <button type="button" onClick={() => go(-1)}>
        Back
      </button>
    );
  const rightButton =
    action === null ? (
      step.hint ? (
        <span className="ledger-tour-hint">{step.hint}</span>
      ) : null
    ) : (
      <button
        type="button"
        className="mod-cta"
        onClick={() => {
          if (action.run) {
            action.run();
          } else {
            go(1);
          }
        }}
      >
        {action.label}
      </button>
    );

  const viewW = win.innerWidth;
  const viewH = win.innerHeight;

  return (
    <>
      {dim ? (
        <svg
          className="ledger-tour-dim"
          width={viewW}
          height={viewH}
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d={[
              `M0,0 H${viewW} V${viewH} H0 Z`,
              ...onScreen.map((r) => roundedRectPath(r, RING_RADIUS)),
            ].join(' ')}
          />
        </svg>
      ) : null}
      {onScreen.map((r, i) => (
        <div
          key={i}
          className="ledger-tour-ring"
          style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
        />
      ))}
      <div
        ref={cardRef}
        className={`ledger-tour-card${compact ? ' is-compact' : ''}`}
        data-step={step.id}
        role="dialog"
        aria-label="Pocket Ledger tour"
        aria-live="polite"
        style={
          position
            ? { left: position.left, top: position.top, width: position.width }
            : { left: 0, top: 0, width: CARD_WIDTH, visibility: 'hidden' }
        }
        // Pressing the card's buttons must not take the focus (and the
        // on-screen keyboard) away from a field the user is typing in.
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button')) {
            e.preventDefault();
          }
        }}
        onMouseDown={(e) => {
          if ((e.target as Element).closest('button')) {
            e.preventDefault();
          }
        }}
      >
        <div className="ledger-tour-head">
          <span className="ledger-tour-progress">
            {progress ? `${number} of ${counted}` : ''}
          </span>
          <button
            ref={closeRef}
            type="button"
            className="ledger-tour-close clickable-icon"
            aria-label="End the tour"
            title="End the tour"
            onClick={() => onEnd(false)}
          />
        </div>
        <div className="ledger-tour-title">{step.title}</div>
        <div className="ledger-tour-body">{body}</div>
        {/* A card that moves on by itself may have no buttons at all. */}
        {leftButton || rightButton ? (
          <div className="ledger-tour-buttons">
            {leftButton ?? <span />}
            {rightButton}
          </div>
        ) : null}
      </div>
    </>
  );
};

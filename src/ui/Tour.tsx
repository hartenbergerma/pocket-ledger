import {
  Area,
  barPosition,
  cardArea,
  CardPosition,
  GAP,
  HEADER_FALLBACK,
  intersects,
  leavesRoomForList,
  MARGIN,
  mergeRects,
  placeCard,
  Rect,
  roundedRectPath,
  shiftToFit,
  Size,
  stepAfter,
  unionRect,
} from './tour-engine';
import {
  keyboardOpen,
  scrollParent,
  TOUR_CARD_MOVED,
  visibleBounds,
} from './viewport';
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
  /**
   * What the user can use during the step (default: the targets). The rest
   * of the page is blocked: clicks, taps, the focus, and the keys that would
   * cancel or save a form.
   */
  usable?: () => HTMLElement[];
  /** Whether the step applies right now; the tour skips it when it does not. */
  applies?: () => boolean;
  /**
   * Once this holds, the tour moves on by itself. After Back into the step,
   * only once it has stopped holding and holds again.
   */
  doneWhen?: () => boolean;
  /**
   * Runs when the tour moves to this step, forwards or with Back, e.g. to undo
   * what was done before. Not when it is taken up again at this step.
   */
  onEnter?: () => void;
  /**
   * The main button. Defaults to "Next" (or "Done" on the last step); `run`
   * does something instead of moving on (the step's doneWhen then moves on).
   * null: no button, `hint` says what to do instead.
   */
  action?: { label: string; run?: () => void } | null;
  hint?: React.ReactNode;
  /** Hide the Back button (e.g. where going back would bounce forward again). */
  noBack?: boolean;
  /** Left out of the step count (steps that only sometimes apply). */
  uncounted?: boolean;
  /** Where the card goes first if it fits (default: below the target). */
  prefer?: 'below' | 'above' | 'right' | 'left';
  /**
   * Without a highlight: put the card at the top of the view, at its end,
   * rather than in the middle of what the user is reading or editing.
   */
  atTop?: boolean;
  /**
   * What the step needs that is gone when the tour is taken up again later
   * (see Tutorial), such as the add form. It is called repeatedly, brings that
   * back, and returns true once it is there.
   */
  restore?: () => boolean;
  /**
   * On phones once the user types in a field (the keyboard leaves little
   * room), and on tablets once the card leaves the field's suggestions too
   * little room, the card turns into a slim bar at the top of the screen that
   * shows only this, e.g. what to enter in that field (default: the step's
   * title). A tap on the bar, Enter in the field or a suggestion picked for
   * it leaves the field (closing the keyboard) and shows the whole card
   * again. Typing in an editor (the ledger file as text) shows the bar only
   * for a step with its own whileTyping.
   */
  whileTyping?: React.ReactNode | (() => React.ReactNode);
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
/** Highlights this close together become one. */
const RING_MERGE_GAP = 8;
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

/** The slim bar's hint that a tap shows the whole card. */
const ExpandIcon = (): JSX.Element => (
  <svg
    className="ledger-tour-expand"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const TEXT_FIELD = 'input, textarea, [contenteditable="true"]';
/** A form's text field, as opposed to an editor. */
const FORM_FIELD = 'input, textarea';
/** A suggestion in the list of a form's field (see TextSuggest, TagSelect). */
const SUGGESTION = '.ledger-suggest-list .suggestion-item, .ledger-tag-option';

/** typingField returns the text field the user is typing in, if any. */
const typingField = (doc: Document): HTMLElement | null => {
  const active = doc.activeElement;
  if (
    !active?.instanceOf(HTMLElement) ||
    !active.matches(TEXT_FIELD) ||
    active.closest('.ledger-tour')
  ) {
    return null;
  }
  return active;
};

/** blurTextField leaves the text field being typed in, if any. */
const blurTextField = (doc: Document): void => {
  const active = doc.activeElement;
  if (active?.instanceOf(HTMLElement) && active.matches(TEXT_FIELD)) {
    active.blur();
  }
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
 * visibleArea is the part of the window the user can see: above the on-screen
 * keyboard and, on phones, clear of the status bar and the home indicator.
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

/** Where an element is on the page, whether it is visible there or not. */
const layoutRect = (el: Element | null): Rect | null => {
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 && r.height > 0 ? r : null;
};

/**
 * cardAreaIn is the part of the visible area the card may use. On phones and
 * tablets it leaves out Obsidian's header and navigation bar: newer versions
 * draw their buttons above the page, so they would cover the card. The page
 * then still holds both, invisible, in the same place.
 */
const cardAreaIn = (
  screen: Area,
  doc: Document,
  header: Element | null,
): Area =>
  doc.body.hasClass('is-mobile')
    ? cardArea(
        screen,
        layoutRect(header),
        // The navigation bar is gone while the keyboard is up.
        keyboardOpen() ? null : layoutRect(doc.querySelector('.mobile-navbar')),
      )
    : screen;

const inTour = (el: Element): boolean => !!el.closest('.ledger-tour');

/** The windows (Obsidian's modals) open in `doc`. */
const openWindows = (doc: Document): Set<Element> =>
  new Set(Array.from(doc.querySelectorAll('.modal-container')));

/**
 * isReachable tells whether the user can get at `el` while the tour blocks
 * the page: it is part of the tour or of what is `usable`, or nothing of the
 * tour covers it (it is in a menu or a list that opens above the tour).
 */
const isReachable = (
  el: Element,
  usable: HTMLElement[],
  doc: Document,
  win: Window,
): boolean => {
  if (inTour(el) || usable.some((u) => u.contains(el))) {
    return true;
  }
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x >= win.innerWidth || y >= win.innerHeight) {
    return false;
  }
  const hit = doc.elementFromPoint(x, y);
  return !!hit && !inTour(hit);
};

/** The element itself or its nearest ancestor that scrolls vertically. */
const scroller = (el: Element): HTMLElement | null => {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (
      node.instanceOf(HTMLElement) &&
      /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
  }
  return null;
};

/**
 * Tour shows the steps one at a time: a card with the step's text, a ring
 * around what it is about, and the rest of the page dimmed. Only what the
 * step lets the user use (see TourStep.usable) takes clicks, taps and the
 * focus, so a step can ask the user to try something and move on once they
 * have, without the rest of the page getting in the way. Menus and
 * suggestion lists open above the tour and stay usable.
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
  /** The step to start at, by index. Default: the first. */
  startAt?: number;
  /** Told the id of each step as it is shown. */
  onStep?: (id: string) => void;
  /** The header of the view the tour is about, which the card keeps clear of. */
  header?: () => Element | null;
}> = ({
  steps,
  doc,
  onEnd,
  progress = true,
  skippable = true,
  startAt = 0,
  onStep,
  header,
}): JSX.Element => {
  const win = doc.defaultView ?? window;
  // Obsidian switches between its phone and tablet layouts as the window
  // changes size, so look at the page rather than at the device.
  const compact = doc.body.hasClass('is-phone') || win.innerWidth < 500;
  const [index, setIndex] = React.useState(startAt);
  // Re-render whenever the page moved under the tour.
  const [, setLayoutVersion] = React.useState(0);
  const direction = React.useRef<1 | -1>(1);
  // Whether the step was entered with Back and its doneWhen has held ever
  // since: it must not move on again right away.
  const cameBack = React.useRef(false);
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
  // Whether the card is the slim bar with the step's whileTyping.
  const [short, setShort] = React.useState(false);
  const shortNow = React.useRef(false);
  // Whether the page is blocked (it is while it is dimmed), and what stays
  // usable, for the guards below.
  const blocking = React.useRef(false);
  const usableNow = React.useRef<() => HTMLElement[]>(() => []);
  // The windows (modals) that were open when the step began. One that opens
  // later came from what the user did in the step (e.g. "Discard changes?"
  // after Cancel): it stays usable, and the card makes way for it.
  const windowsAtStart = React.useRef<Set<Element>>(openWindows(doc));
  const windowOpen = React.useRef(false);

  const step = steps[index];

  React.useEffect(() => {
    onStep?.(step.id);
  }, [step.id, onStep]);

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
      cameBack.current = dir === -1;
      steps[next].onEnter?.();
      setShort(false);
      windowsAtStart.current = openWindows(doc);
      setIndex(next);
    },
    [steps, index, onEnd, doc],
  );

  const targets = (step.targets?.() ?? []).filter(isShown);
  const rects = targets.map((el) => toRect(el.getBoundingClientRect()));
  const screen = visibleArea(doc, win);
  const area = cardAreaIn(screen, doc, header?.() ?? null);
  // A step whose target is somewhere else (another tab, scrolled away) shows
  // only its card, without dimming the page.
  const wantsTarget = step.targets !== undefined;
  // Elements side by side get one ring rather than two crossing ones.
  const onScreen = mergeRects(
    rects.filter((r) => intersects(r, screen)),
    RING_MERGE_GAP,
  );
  const dim = !wantsTarget || onScreen.length > 0;
  const newWindows = (): HTMLElement[] =>
    Array.from(openWindows(doc))
      .filter((w) => !windowsAtStart.current.has(w))
      .map((w) => w.querySelector<HTMLElement>('.modal'))
      .filter((m): m is HTMLElement => m !== null && isShown(m));
  // While such a window is open, only it can be used, and the tour shows
  // nothing over it: no card, no highlight.
  const usableEls = (): HTMLElement[] => {
    const windows = newWindows();
    return windows.length > 0
      ? windows
      : ((step.usable ?? step.targets)?.() ?? []).filter(isShown);
  };
  const usable = usableEls();
  const cardMakesWay = newWindows().length > 0;
  windowOpen.current = cardMakesWay;
  const rings = cardMakesWay ? [] : onScreen;
  // The holes in the blocking layer, and in the dimming: what is usable and
  // what is highlighted is not dimmed.
  const openRects = mergeRects(
    usable
      .map((el) => toRect(el.getBoundingClientRect()))
      .filter((r) => intersects(r, screen)),
    RING_MERGE_GAP,
  );
  const clearRects = mergeRects([...rings, ...openRects], RING_MERGE_GAP);
  blocking.current = dim;
  usableNow.current = usableEls;

  // Keep the blocked part of the page blocked for the keyboard as well.
  React.useEffect(() => {
    const reachable = (el: Element): boolean =>
      isReachable(el, usableNow.current(), doc, win);
    const stop = (e: Event): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // The focus cannot move into the blocked part (Tab, or Enter moving on
    // to the next field): it stays where it was.
    const onFocus = (e: FocusEvent): void => {
      const el = e.target as Node | null;
      if (!blocking.current || !el?.instanceOf(HTMLElement) || reachable(el)) {
        return;
      }
      const before = e.relatedTarget as Node | null;
      if (
        before?.instanceOf(HTMLElement) &&
        before.isConnected &&
        reachable(before)
      ) {
        before.focus({ preventScroll: true });
      } else {
        el.blur();
      }
    };
    const submitOf = (target: EventTarget | null): Element | null => {
      const el = target as Node | null;
      return el?.instanceOf(HTMLElement)
        ? (el.closest('form')?.querySelector('button[type="submit"]') ?? null)
        : null;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (!blocking.current) {
        return;
      }
      // Escape cancels a form or closes a window, unless a menu, a
      // suggestion list or a window opened in the step is open: those close
      // themselves.
      if (
        e.key === 'Escape' &&
        !windowOpen.current &&
        !doc.querySelector('.menu, .suggestion-container')
      ) {
        stop(e);
      }
      // Ctrl/Cmd+Enter saves a form.
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        const submit = submitOf(e.target);
        if (submit && !reachable(submit)) {
          stop(e);
        }
      }
    };
    // Enter in a field saves a form too.
    const onSubmit = (e: SubmitEvent): void => {
      if (!blocking.current) {
        return;
      }
      const submit = e.submitter ?? submitOf(e.target);
      if (submit && !reachable(submit)) {
        stop(e);
      }
    };
    doc.addEventListener('focusin', onFocus, true);
    win.addEventListener('keydown', onKey, true);
    win.addEventListener('submit', onSubmit, true);
    return () => {
      doc.removeEventListener('focusin', onFocus, true);
      win.removeEventListener('keydown', onKey, true);
      win.removeEventListener('submit', onSubmit, true);
    };
  }, [doc, win]);

  // On a phone, the slim bar gives way to the whole card once the user is
  // done with the field: Enter in it, or a suggestion picked for it. The
  // field is left, which closes the keyboard.
  React.useEffect(() => {
    const endTyping = (): void => {
      blurTextField(doc);
      setShort(false);
    };
    // Only after the form has handled the key or the pick: it may move the
    // focus on to the next field in a timeout of its own (see focusSoon).
    const afterTheForm = (): void => {
      win.setTimeout(() => win.setTimeout(endTyping, 0), 0);
    };
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as Node | null;
      if (
        shortNow.current &&
        !windowOpen.current &&
        e.key === 'Enter' &&
        !e.isComposing &&
        !e.ctrlKey &&
        !e.metaKey &&
        el?.instanceOf(HTMLInputElement) &&
        !inTour(el)
      ) {
        afterTheForm();
      }
    };
    const onPick = (e: MouseEvent): void => {
      const el = e.target as Node | null;
      if (
        shortNow.current &&
        !windowOpen.current &&
        el?.instanceOf(Element) &&
        el.closest(SUGGESTION)
      ) {
        afterTheForm();
      }
    };
    win.addEventListener('keydown', onKey, true);
    doc.addEventListener('mousedown', onPick, true);
    return () => {
      win.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('mousedown', onPick, true);
    };
  }, [doc, win]);

  // A field the new step blocks loses the focus (and, on phones, the
  // keyboard), so that nothing is typed into it. On phones, a step that
  // moved on by itself (its doneWhen) closes the keyboard as well, as the
  // buttons do: the new card needs the room.
  const firstStep = React.useRef(true);
  React.useEffect(() => {
    const moved = !firstStep.current;
    firstStep.current = false;
    const id = win.setTimeout(() => {
      const active = doc.activeElement;
      if (
        blocking.current &&
        active?.instanceOf(HTMLElement) &&
        active !== doc.body &&
        !isReachable(active, usableNow.current(), doc, win)
      ) {
        active.blur();
      } else if (moved && doc.body.hasClass('is-mobile')) {
        blurTextField(doc);
      }
    }, 0);
    return () => win.clearTimeout(id);
  }, [index, doc, win]);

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
      if (!step.doneWhen?.()) {
        cameBack.current = false;
      } else if (!cameBack.current) {
        go(1);
        return;
      }
      // A field that stops being usable while it has the focus (what is
      // usable can change with what is entered) is left, and the whole
      // card shows again.
      const active = typingField(doc);
      if (
        active &&
        blocking.current &&
        !isReachable(active, usableNow.current(), doc, win)
      ) {
        active.blur();
        setShort(false);
      }
      // It stays short until the user taps the card. (On tablets, see fitRef.)
      const typingIn = compact ? typingField(doc) : null;
      if (
        typingIn &&
        (step.whileTyping !== undefined || typingIn.matches(FORM_FIELD))
      ) {
        setShort(true);
      }
      const visible = visibleArea(doc, win);
      const now = [visible, cardAreaIn(visible, doc, header?.() ?? null)];
      const key = JSON.stringify([
        [
          ...(step.targets?.() ?? []).filter(isShown),
          ...usableNow.current(),
        ].map((el) => toRect(el.getBoundingClientRect())),
        now,
        doc.activeElement?.tagName,
        String(doc.activeElement?.className),
        // What is typed into the usable fields, and which has the focus:
        // a card may show what is entered (see the tour's example).
        usableNow
          .current()
          .flatMap((el) => Array.from(el.querySelectorAll('input')))
          .map((i) => `${i === doc.activeElement ? '>' : ''}${i.value}`),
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
        // The slim bar follows what is typed.
        if (shortNow.current) {
          setLayoutVersion((v) => v + 1);
        }
      }
    };
    const id = win.setInterval(look, POLL);
    // A field taking the focus may have to move the card at once, and the
    // slim bar follows the typing.
    doc.addEventListener('focusin', look);
    doc.addEventListener('input', look);
    return () => {
      win.clearInterval(id);
      doc.removeEventListener('focusin', look);
      doc.removeEventListener('input', look);
    };
  }, [step, go, doc, win, compact, header]);

  // Bring the step's highlighted part into view when the step starts: all of
  // it, centred, or its top if it is too tall.
  React.useEffect(() => {
    const id = win.setTimeout(() => {
      const shownTargets = (step.targets?.() ?? []).filter(isShown);
      const r = unionRect(shownTargets.map((el) => el.getBoundingClientRect()));
      const first = shownTargets[0];
      if (!r || !first) {
        return;
      }
      // What shows of the page that scrolls it (the dashboard below its
      // header, the form), not just of the window.
      const parent = scrollParent(first);
      const free = cardAreaIn(visibleArea(doc, win), doc, header?.() ?? null);
      const clip = parent?.getBoundingClientRect();
      const top = Math.max(free.top, clip?.top ?? -Infinity);
      const bottom = Math.min(free.bottom, clip?.bottom ?? Infinity);
      if (r.top >= top + MARGIN && r.top + r.height <= bottom - MARGIN) {
        return;
      }
      const room = bottom - top;
      const delta =
        r.height + 2 * MARGIN <= room
          ? r.top - (top + (room - r.height) / 2)
          : r.top - top - MARGIN;
      if (parent) {
        parent.scrollBy({ top: delta, behavior: 'smooth' });
      } else {
        first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 60);
    return () => win.clearTimeout(id);
  }, [step, doc, win, header]);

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

  const size: Size | null =
    cardHeight === null ? null : { width: CARD_WIDTH, height: cardHeight };
  const place = (anchor: Rect | null): CardPosition | null =>
    size ? placeCard(anchor, size, area, compact, step.prefer, screen) : null;
  const field = typingField(doc);
  const fieldRect = field ? toRect(field.getBoundingClientRect()) : null;
  // On a phone, while the user types in a field of the highlighted part, the
  // card keeps clear of that field (the form keeps it in view itself).
  let typing =
    compact && field && targets.some((t) => t.contains(field)) ? field : null;
  let position = place(typing ? fieldRect : unionRect(onScreen));
  // The card never covers a field being typed in elsewhere either: the
  // field's suggestions would open in front of the card, the field behind it.
  if (
    field &&
    fieldRect &&
    !typing &&
    position &&
    size &&
    intersects(fieldRect, {
      left: position.left,
      top: position.top,
      right: position.left + position.width,
      bottom: position.top + size.height,
    })
  ) {
    typing = field;
    position = place(compact ? fieldRect : unionRect([...onScreen, fieldRect]));
  }

  if (position && step.atTop && onScreen.length === 0) {
    // On phones and tablets the area starts below the header already.
    const head = layoutRect(header?.() ?? null);
    const top = doc.body.hasClass('is-mobile')
      ? area.top
      : head
        ? head.top + head.height
        : area.top + HEADER_FALLBACK;
    const right = head ? head.left + head.width : area.right;
    position = {
      ...position,
      left: compact
        ? position.left
        : Math.max(area.left + MARGIN, right - MARGIN - position.width),
      top: top + MARGIN,
    };
  }

  const shortened = short;
  shortNow.current = shortened;
  if (shortened) {
    position = barPosition(area, compact);
  }

  // Suggestion lists keep clear of the card (see TextSuggest): tell them
  // whenever it appears, moves or goes.
  const placed =
    position && size
      ? [position.left, position.top, position.width, size.height].join()
      : '';
  React.useEffect(() => {
    doc.dispatchEvent(new CustomEvent(TOUR_CARD_MOVED));
  }, [placed, doc]);
  React.useEffect(
    () => () => {
      win.setTimeout(
        () => doc.dispatchEvent(new CustomEvent(TOUR_CARD_MOVED)),
        0,
      );
    },
    [doc, win],
  );

  // The slim bar covers the top of the screen: scroll the field being typed
  // in, or else the highlighted part, out from under it.
  const fitBelowBar = (): void => {
    const target = fieldRect ?? unionRect(onScreen);
    const first = field ?? targets[0];
    if (!position || !size || !target || !first) {
      return;
    }
    const shift = position.top + size.height + GAP - target.top;
    if (shift > 0) {
      scrollParent(first)?.scrollBy({ top: -shift, behavior: 'smooth' });
    }
  };

  // Whether, on a tablet, the whole card covers the field being typed in or
  // leaves its suggestions too little room.
  const cardInTheWay = (): boolean => {
    if (!field || !position || !size || cardMakesWay) {
      return false;
    }
    if (!field.matches(FORM_FIELD) && step.whileTyping === undefined) {
      return false;
    }
    const card: Rect = {
      left: position.left,
      top: position.top,
      width: position.width,
      height: size.height,
    };
    // The list lines up with the whole field (see TextSuggest).
    const box = (
      field.closest('.ledger-field') ?? field
    ).getBoundingClientRect();
    const covered = intersects(box, {
      left: card.left,
      top: card.top,
      right: card.left + card.width,
      bottom: card.top + card.height,
    });
    return (
      covered ||
      (field.closest('.ledger-suggest-input') !== null &&
        !leavesRoomForList(box, card, screen))
    );
  };

  // On a phone with the keyboard up, the card may find no room above or below
  // its target and cover it. Then scroll the page so that both fit, once the
  // page has settled (the form scrolls the focused field into view itself) and
  // only once per step, visible area and focus, so the tour fights neither the
  // form nor the user's own scrolling. The watcher above calls this.
  fitRef.current = (): void => {
    if (shortened) {
      fitBelowBar();
      return;
    }
    if (!compact && doc.body.hasClass('is-mobile') && cardInTheWay()) {
      stableLooks.current = 0;
      setShort(true);
      return;
    }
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
  const whileTyping =
    step.whileTyping === undefined ? (
      <div className="ledger-tour-short-note">{step.title}</div>
    ) : isRenderFunction(step.whileTyping) ? (
      step.whileTyping()
    ) : (
      step.whileTyping
    );

  // On phones, the buttons that move the tour on close the on-screen
  // keyboard: the next card needs the room.
  const closeKeyboard = (): void => {
    if (doc.body.hasClass('is-mobile')) {
      blurTextField(doc);
    }
  };

  const leftButton =
    index === 0 ? (
      skippable ? (
        <button type="button" onClick={() => onEnd(false)}>
          Skip tour
        </button>
      ) : null
    ) : step.noBack ? null : (
      <button
        type="button"
        onClick={() => {
          closeKeyboard();
          go(-1);
        }}
      >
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
          closeKeyboard();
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
  // The whole window, with holes for `holes`.
  const withHoles = (holes: Rect[]): string =>
    [
      `M0,0 H${viewW} V${viewH} H0 Z`,
      ...holes.map((r) => roundedRectPath(r, RING_RADIUS)),
    ].join(' ');

  return (
    <>
      {dim ? (
        <>
          <svg
            className="ledger-tour-dim"
            width={viewW}
            height={viewH}
            aria-hidden="true"
          >
            <path fillRule="evenodd" d={withHoles(clearRects)} />
          </svg>
          {/* Takes the clicks and taps outside what is usable. The wheel
              still scrolls what is underneath. */}
          <svg
            className="ledger-tour-block"
            width={viewW}
            height={viewH}
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d={withHoles(openRects)}
              onWheel={(e) => {
                const under = doc
                  .elementsFromPoint(e.clientX, e.clientY)
                  .find((el) => !inTour(el));
                const line = e.deltaMode === 1 ? 16 : 1;
                (under ? scroller(under) : null)?.scrollBy({
                  top: e.deltaY * line,
                  left: e.deltaX * line,
                });
              }}
            />
          </svg>
        </>
      ) : null}
      {rings.map((r, i) => (
        <div
          key={i}
          className="ledger-tour-ring"
          style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
        />
      ))}
      <div
        ref={cardRef}
        className={`ledger-tour-card${compact ? ' is-compact' : ''}${
          shortened ? ' is-short' : ''
        }`}
        data-step={step.id}
        role="dialog"
        aria-label="Pocket Ledger tour"
        aria-live="polite"
        style={
          position
            ? {
                left: position.left,
                top: position.top,
                width: position.width,
                visibility: cardMakesWay ? 'hidden' : undefined,
              }
            : { left: 0, top: 0, width: CARD_WIDTH, visibility: 'hidden' }
        }
        // Pressing the card's buttons must not take the focus away from a
        // field the user is typing in (closeKeyboard decides on phones).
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
        // A tap on a short card shows all of it, without the keyboard.
        onClick={(e) => {
          if (shortened && !(e.target as Element).closest('button')) {
            blurTextField(doc);
            setShort(false);
          }
        }}
      >
        {shortened ? (
          <div className="ledger-tour-short">
            <div className="ledger-tour-short-text">{whileTyping}</div>
            <ExpandIcon />
          </div>
        ) : null}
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
        {shortened ? null : (
          <>
            <div className="ledger-tour-title">{step.title}</div>
            <div className="ledger-tour-body">{body}</div>
          </>
        )}
        {/* A card that moves on by itself may have no buttons at all. */}
        {!shortened && (leftButton || rightButton) ? (
          <div className="ledger-tour-buttons">
            {leftButton ?? <span />}
            {rightButton}
          </div>
        ) : null}
      </div>
    </>
  );
};

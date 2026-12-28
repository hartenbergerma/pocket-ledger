/**
 * Helpers that keep form fields and their suggestion lists clear of the
 * on-screen keyboard.
 *
 * Obsidian's mobile app publishes the keyboard height as the CSS variable
 * `--keyboard-height`. Depending on the platform the app window itself may
 * also shrink when the keyboard opens. Subtracting the keyboard height from
 * the current window height would then count the keyboard twice (leaving a
 * gap the size of the keyboard). Instead the keyboard's top edge is taken
 * from the window's full height, i.e. its height while the keyboard was
 * closed, so both cases (and the visual viewport, where a webview reports
 * it) give the same answer: the area of the screen the user can actually
 * see, in the same coordinates getBoundingClientRect uses.
 */

export interface VisibleBounds {
  top: number;
  bottom: number;
}

const keyboardHeight = (): number => {
  const raw = getComputedStyle(activeDocument.documentElement).getPropertyValue(
    '--keyboard-height',
  );
  const n = parseFloat(raw);
  return Number.isNaN(n) ? 0 : n;
};

// The window height without the keyboard, per window width (so rotating the
// phone does not mix up portrait and landscape).
const fullHeights = new Map<number, number>();

const fullHeight = (): number => {
  const width = window.innerWidth;
  const known = Math.max(fullHeights.get(width) ?? 0, window.innerHeight);
  // Only ever raise the remembered height: the window may shrink for the
  // keyboard a moment before Obsidian publishes the keyboard height, and that
  // shrunken height must not be mistaken for the full one.
  if (keyboardHeight() === 0) {
    fullHeights.set(width, known);
  }
  return known;
};

// Record the full height as it changes, so it is known before a form opens
// with the keyboard already up (e.g. from the command palette).
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => void fullHeight());
}

export const visibleBounds = (): VisibleBounds => {
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const keyboardTop = fullHeight() - keyboardHeight();
  return {
    top,
    bottom: Math.min(vvBottom, window.innerHeight, keyboardTop),
  };
};

/**
 * keyboardOpen reports whether the on-screen keyboard is up, however the
 * platform shows it (Obsidian's variable, or a smaller window or viewport).
 */
export const keyboardOpen = (): boolean =>
  keyboardHeight() > 0 || visibleBounds().bottom < fullHeight() - 50;

/**
 * keyboardButtonShown reports whether Obsidian shows its "x" (which closes the
 * keyboard) above the right end of the on-screen keyboard, where it would cover
 * a button of ours. The iPhone app draws it over the page since 1.16: it is no
 * element of the page and its position is not published, so whether it covers
 * something cannot be measured. It comes with the app's native interface,
 * which the body's class tells. Android shows it only while a note is edited.
 */
export const keyboardButtonShown = (): boolean => {
  const { classList } = activeDocument.body;
  return (
    classList.contains('has-native-chrome') &&
    !classList.contains('is-android') &&
    keyboardOpen()
  );
};

/**
 * TOUR_CARD_MOVED is sent to the document whenever the tour's card (see
 * Tour.tsx) appears, moves or goes, so that suggestion lists can keep clear
 * of it.
 */
export const TOUR_CARD_MOVED = 'ledger-tour-card-moved';

/** Where the tour's card is on screen; null while none is shown. */
export const tourCardRect = (): DOMRect | null => {
  const card = activeDocument.querySelector<HTMLElement>('.ledger-tour-card');
  if (!card || getComputedStyle(card).visibility === 'hidden') {
    return null;
  }
  const r = card.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
};

/** The nearest ancestor that scrolls vertically. */
export const scrollParent = (el: HTMLElement): HTMLElement | null => {
  let node = el.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (
      /(auto|scroll)/.test(style.overflowY) &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
};

// The gap kept between an element and the edges of the visible area.
const MARGIN = 8;

/** The part of `parent` (which scrolls `el`) the user can see. */
const visibleArea = (el: HTMLElement, parent: HTMLElement): VisibleBounds => {
  const bounds = visibleBounds();
  const parentRect = parent.getBoundingClientRect();
  // Obsidian's floating navigation bar on phones covers the bottom of the
  // workspace (but not the Add window, which sits above it).
  const navbar = activeDocument.querySelector<HTMLElement>('.mobile-navbar');
  const navTop =
    navbar &&
    getComputedStyle(navbar).display !== 'none' &&
    navbar.getClientRects().length > 0 &&
    !el.closest('.modal')
      ? navbar.getBoundingClientRect().top
      : Infinity;
  return {
    top: Math.max(bounds.top, parentRect.top),
    bottom: Math.min(bounds.bottom, parentRect.bottom, navTop),
  };
};

/**
 * ensureVisible scrolls `el` into the visible area, leaving `reserve` pixels
 * below it (room for a suggestion list). It scrolls only as far as needed and
 * never pushes the top of `el` out of view.
 */
export const ensureVisible = (el: HTMLElement, reserve = 0): void => {
  const parent = scrollParent(el);
  if (!parent) {
    return;
  }
  const vis = visibleArea(el, parent);
  const rect = el.getBoundingClientRect();
  const overflow = rect.bottom + reserve + MARGIN - vis.bottom;
  if (overflow > 0) {
    parent.scrollTop += Math.min(
      overflow,
      Math.max(0, rect.top - vis.top - MARGIN),
    );
  } else if (rect.top < vis.top) {
    parent.scrollTop -= vis.top - rect.top + MARGIN;
  }
};

/**
 * showAboveKeyboard scrolls so that the bottom of `el` sits just above the
 * bottom of the visible area (the top of the on-screen keyboard) and all of it
 * shows. When `el` is taller than the visible area, `keep` (an element inside
 * it, such as the focused field) stays in view and as much as fits of what
 * follows it shows. An element that is fully in view already stays put.
 */
export const showAboveKeyboard = (
  el: HTMLElement,
  keep: HTMLElement = el,
): void => {
  const parent = scrollParent(el);
  if (!parent) {
    return;
  }
  const vis = visibleArea(el, parent);
  const rect = el.getBoundingClientRect();
  // How far to scroll the content up to bring the bottom of `el` to the
  // bottom of the visible area.
  let delta = rect.bottom + MARGIN - vis.bottom;
  if (delta < 0) {
    // Its bottom shows already: scroll back only to uncover a hidden top.
    delta = Math.max(delta, Math.min(0, rect.top - vis.top - MARGIN));
  }
  // Never so far that the top of `keep` leaves the view.
  delta = Math.min(delta, keep.getBoundingClientRect().top - vis.top - MARGIN);
  if (delta !== 0) {
    parent.scrollTop += delta;
  }
};

/**
 * onVisibleAreaChange calls `cb` whenever the visible area may have changed
 * (keyboard opening or closing, rotation, window resize). Returns a cleanup
 * function.
 */
export const onVisibleAreaChange = (cb: () => void): (() => void) => {
  const vv = window.visualViewport;
  window.addEventListener('resize', cb);
  vv?.addEventListener('resize', cb);
  vv?.addEventListener('scroll', cb);
  // Obsidian updates --keyboard-height on the body without necessarily
  // resizing the window.
  const observer =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(cb)
      : undefined;
  observer?.observe(activeDocument.body, {
    attributes: true,
    attributeFilter: ['style', 'class'],
  });
  observer?.observe(activeDocument.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'class'],
  });
  return () => {
    window.removeEventListener('resize', cb);
    vv?.removeEventListener('resize', cb);
    vv?.removeEventListener('scroll', cb);
    observer?.disconnect();
  };
};

/**
 * revealOnFocus calls `reveal`, which scrolls the focused field into view,
 * whenever a field inside `root` gets focus and whenever the visible area
 * changes (see onVisibleAreaChange). `reveal` checks itself whether the field
 * it is for has the focus. Returns a cleanup function.
 */
export const revealOnFocus = (
  root: HTMLElement,
  reveal: () => void,
): (() => void) => {
  const timers = new Set<number>();
  const revealIn = (ms: number): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      reveal();
    }, ms);
    timers.add(timer);
  };
  const onFocusIn = (): void => {
    // Once now and once more after the keyboard has finished opening.
    revealIn(60);
    revealIn(400);
  };
  root.addEventListener('focusin', onFocusIn);
  const stop = onVisibleAreaChange(reveal);
  return () => {
    root.removeEventListener('focusin', onFocusIn);
    timers.forEach((timer) => window.clearTimeout(timer));
    stop();
  };
};

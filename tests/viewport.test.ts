import {
  ensureVisible,
  keyboardButtonShown,
  revealOnFocus,
  showAboveKeyboard,
} from '../src/ui/viewport';

/**
 * A list that scrolls inside a 400px tall area (the space above the
 * keyboard), holding a card with one field in it. Positions are given as they
 * are at the start, in viewport coordinates, and follow the scroll position.
 */
const setup = (opts: {
  scrollTop: number;
  cardTop: number;
  cardHeight: number;
  fieldTop: number;
}): { card: HTMLElement; field: HTMLElement; scrollTop: () => number } => {
  document.body.innerHTML = '';
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  const card = document.createElement('div');
  const field = document.createElement('div');
  card.appendChild(field);
  scroller.appendChild(card);
  document.body.appendChild(scroller);

  let scrollTop = opts.scrollTop;
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => scrollTop,
    set: (v: number) => {
      scrollTop = v;
    },
  });
  Object.defineProperty(scroller, 'scrollHeight', { value: 5000 });
  Object.defineProperty(scroller, 'clientHeight', { value: 400 });
  const rect = (top: number, height: number): DOMRect =>
    ({ top, bottom: top + height, height }) as DOMRect;
  const moved = (top: number): number => top - (scrollTop - opts.scrollTop);
  scroller.getBoundingClientRect = () => rect(0, 400);
  card.getBoundingClientRect = () => rect(moved(opts.cardTop), opts.cardHeight);
  field.getBoundingClientRect = () => rect(moved(opts.fieldTop), 40);
  return { card, field, scrollTop: () => scrollTop };
};

describe('showAboveKeyboard()', () => {
  test('moves a card the keyboard covers to just above it', () => {
    const { card, field, scrollTop } = setup({
      scrollTop: 1000,
      cardTop: 200,
      cardHeight: 300,
      fieldTop: 220,
    });
    showAboveKeyboard(card, field);
    expect(card.getBoundingClientRect().bottom).toEqual(392);
    expect(scrollTop()).toEqual(1108);
  });

  test('leaves a card that is fully in view where it is', () => {
    const { card, field, scrollTop } = setup({
      scrollTop: 1000,
      cardTop: 50,
      cardHeight: 200,
      fieldTop: 100,
    });
    showAboveKeyboard(card, field);
    expect(scrollTop()).toEqual(1000);
  });

  test('uncovers the top of a card that is scrolled up too far', () => {
    const { card, field } = setup({
      scrollTop: 1000,
      cardTop: -50,
      cardHeight: 200,
      fieldTop: 50,
    });
    showAboveKeyboard(card, field);
    expect(card.getBoundingClientRect().top).toEqual(8);
  });

  test('keeps the focused field in view when the card does not fit', () => {
    const { card, field } = setup({
      scrollTop: 1000,
      cardTop: 100,
      cardHeight: 600,
      fieldTop: 150,
    });
    showAboveKeyboard(card, field);
    expect(field.getBoundingClientRect().top).toEqual(8);
  });

  test('shows the lower part of a tall card when its field is low', () => {
    const { card, field } = setup({
      scrollTop: 1000,
      cardTop: 100,
      cardHeight: 600,
      fieldTop: 600,
    });
    showAboveKeyboard(card, field);
    expect(card.getBoundingClientRect().bottom).toEqual(392);
    expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(8);
  });
});

describe('ensureVisible()', () => {
  test('moves a covered field up and leaves the reserve below it', () => {
    const { field } = setup({
      scrollTop: 1000,
      cardTop: 300,
      cardHeight: 300,
      fieldTop: 380,
    });
    ensureVisible(field, 200);
    expect(field.getBoundingClientRect().bottom).toEqual(400 - 200 - 8);
  });

  test('leaves a field alone that has the reserve below it', () => {
    const { field, scrollTop } = setup({
      scrollTop: 1000,
      cardTop: 50,
      cardHeight: 300,
      fieldTop: 100,
    });
    ensureVisible(field, 200);
    expect(scrollTop()).toEqual(1000);
  });
});

const setKeyboard = (height: number): void =>
  document.documentElement.style.setProperty(
    '--keyboard-height',
    `${height}px`,
  );

describe('keyboardButtonShown()', () => {
  afterEach(() => {
    setKeyboard(0);
    document.body.className = '';
  });

  test.each([
    ['is-phone has-native-chrome', 336, true],
    ['is-phone has-native-chrome', 0, false],
    ['is-phone', 336, false],
    ['is-phone is-android has-native-chrome', 336, false],
  ])('%s with a %dpx keyboard: %s', (classes, height, shown) => {
    document.body.className = classes;
    setKeyboard(height);
    expect(keyboardButtonShown()).toEqual(shown);
  });
});

describe('revealOnFocus()', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('reveals on focus and on resize until it is stopped', () => {
    const root = document.createElement('div');
    const input = document.createElement('input');
    root.appendChild(input);
    document.body.appendChild(root);
    const reveal = jest.fn();
    const stop = revealOnFocus(root, reveal);

    input.focus();
    jest.advanceTimersByTime(400);
    expect(reveal).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('resize'));
    expect(reveal).toHaveBeenCalledTimes(3);

    input.blur();
    input.focus();
    stop();
    jest.advanceTimersByTime(400);
    window.dispatchEvent(new Event('resize'));
    expect(reveal).toHaveBeenCalledTimes(3);
  });
});

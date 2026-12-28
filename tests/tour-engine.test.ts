import {
  Area,
  BAR_MAX_WIDTH,
  barPosition,
  cardArea,
  GAP,
  HEADER_FALLBACK,
  intersects,
  leavesRoomForList,
  MARGIN,
  mergeRects,
  placeCard,
  roundedRectPath,
  shiftToFit,
  stepAfter,
  unionRect,
} from '../src/ui/tour-engine';

describe('stepAfter', () => {
  const always = {};
  const never = { applies: () => false };
  const yes = { applies: () => true };

  test('moves to the next step', () => {
    expect(stepAfter([always, always, always], 0, 1)).toBe(1);
    expect(stepAfter([always, always, always], 2, -1)).toBe(1);
  });

  test('skips steps that do not apply, in the direction of travel', () => {
    expect(stepAfter([always, never, never, yes], 0, 1)).toBe(3);
    expect(stepAfter([yes, never, never, always], 3, -1)).toBe(0);
  });

  test('returns null past either end', () => {
    expect(stepAfter([always, always], 1, 1)).toBeNull();
    expect(stepAfter([always, always], 0, -1)).toBeNull();
    expect(stepAfter([always, never, never], 0, 1)).toBeNull();
  });
});

describe('unionRect', () => {
  test('spans all rectangles', () => {
    expect(
      unionRect([
        { left: 10, top: 20, width: 30, height: 40 },
        { left: 0, top: 50, width: 20, height: 30 },
      ]),
    ).toEqual({ left: 0, top: 20, width: 40, height: 60 });
  });

  test('is null for none', () => {
    expect(unionRect([])).toBeNull();
  });
});

describe('mergeRects', () => {
  test('joins rectangles that overlap or touch', () => {
    // Two buttons above each other in the sidebar, with their padding.
    expect(
      mergeRects([
        { left: 0, top: 0, width: 40, height: 40 },
        { left: 0, top: 36, width: 40, height: 40 },
      ]),
    ).toEqual([{ left: 0, top: 0, width: 40, height: 76 }]);
    expect(
      mergeRects([
        { left: 0, top: 0, width: 10, height: 10 },
        { left: 10, top: 0, width: 10, height: 10 },
      ]),
    ).toEqual([{ left: 0, top: 0, width: 20, height: 10 }]);
  });

  test('joins rectangles up to the gap apart', () => {
    const rects = [
      { left: 0, top: 0, width: 10, height: 10 },
      { left: 0, top: 16, width: 10, height: 10 },
    ];
    expect(mergeRects(rects, 6)).toEqual([
      { left: 0, top: 0, width: 10, height: 26 },
    ]);
    expect(mergeRects(rects, 5)).toEqual(rects);
  });

  test('keeps rectangles apart that do not', () => {
    const apart = [
      { left: 0, top: 0, width: 10, height: 10 },
      { left: 0, top: 30, width: 10, height: 10 },
    ];
    expect(mergeRects(apart)).toEqual(apart);
  });

  test('joins chains, whatever their order', () => {
    expect(
      mergeRects([
        { left: 0, top: 0, width: 10, height: 10 },
        { left: 0, top: 40, width: 10, height: 10 },
        { left: 0, top: 10, width: 10, height: 30 },
      ]),
    ).toEqual([{ left: 0, top: 0, width: 10, height: 50 }]);
  });
});

describe('intersects', () => {
  const area: Area = { left: 0, top: 0, right: 100, bottom: 100 };
  test('partly inside counts', () => {
    expect(intersects({ left: 90, top: 90, width: 50, height: 50 }, area)).toBe(
      true,
    );
  });
  test('outside does not', () => {
    expect(intersects({ left: 0, top: 120, width: 50, height: 50 }, area)).toBe(
      false,
    );
  });
});

describe('placeCard', () => {
  const desktop: Area = { left: 0, top: 0, right: 1400, bottom: 900 };
  const phone: Area = { left: 0, top: 59, right: 390, bottom: 810 };
  const card = { width: 340, height: 150 };

  test('centres the card without a target', () => {
    const p = placeCard(null, card, desktop, false);
    expect(p.placement).toBe('center');
    expect(p.left).toBe((1400 - 340) / 2);
    expect(p.top).toBe((900 - 150) / 2);
    expect(p.width).toBe(340);
  });

  test('centres the card when the target is out of sight', () => {
    const target = { left: 100, top: 1200, width: 50, height: 50 };
    expect(placeCard(target, card, desktop, false).placement).toBe('center');
  });

  test('goes below the target, aligned with its left edge', () => {
    const target = { left: 300, top: 100, width: 200, height: 40 };
    const p = placeCard(target, card, desktop, false);
    expect(p).toEqual({
      left: 300,
      top: 140 + GAP,
      width: 340,
      placement: 'below',
    });
  });

  test('stays inside the area on the right', () => {
    const target = { left: 1300, top: 100, width: 40, height: 40 };
    const p = placeCard(target, card, desktop, false);
    expect(p.placement).toBe('below');
    expect(p.left).toBe(1400 - MARGIN - 340);
  });

  test('goes above the target when there is no room below', () => {
    const target = { left: 300, top: 800, width: 200, height: 40 };
    const p = placeCard(target, card, desktop, false);
    expect(p.placement).toBe('above');
    expect(p.top).toBe(800 - GAP - 150);
  });

  test('goes beside a tall target', () => {
    const target = { left: 20, top: 10, width: 300, height: 880 };
    const p = placeCard(target, card, desktop, false);
    expect(p.placement).toBe('right');
    expect(p.left).toBe(320 + GAP);
    expect(p.top).toBe(MARGIN);
  });

  test('covers the target at the area edge when nothing fits', () => {
    const target = { left: 10, top: 10, width: 1380, height: 880 };
    const p = placeCard(target, card, desktop, false);
    expect(p.placement).toBe('over');
    expect(p.top + 150).toBe(900 - MARGIN);
  });

  test('spans the width on phones', () => {
    const target = { left: 20, top: 200, width: 100, height: 40 };
    const p = placeCard(target, card, phone, true);
    expect(p).toEqual({
      left: MARGIN,
      top: 240 + GAP,
      width: 390 - 2 * MARGIN,
      placement: 'below',
    });
  });

  test('never goes beside the target on phones', () => {
    // A field in the middle of a short visible area (keyboard open).
    const area: Area = { left: 0, top: 59, right: 390, bottom: 400 };
    const target = { left: 20, top: 180, width: 350, height: 60 };
    const p = placeCard(target, card, area, true);
    expect(p.placement).toBe('over');
    // More room below the field than above it: the card goes to the bottom.
    expect(p.top).toBe(400 - MARGIN - 150);
  });
});

describe('roundedRectPath', () => {
  test('draws a closed path around the rectangle', () => {
    const d = roundedRectPath({ left: 10, top: 20, width: 100, height: 50 }, 8);
    expect(d.startsWith('M18,20')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });

  test('limits the radius to half the smaller side', () => {
    const d = roundedRectPath({ left: 0, top: 0, width: 10, height: 6 }, 8);
    expect(d.startsWith('M3,0')).toBe(true);
  });
});

describe('placeCard with a preferred side', () => {
  const area: Area = { left: 0, top: 0, right: 1400, bottom: 900 };
  const card = { width: 340, height: 150 };
  // Two ribbon buttons at the left edge of the window.
  const ribbon = { left: 4, top: 254, width: 36, height: 62 };

  test('goes there when it fits', () => {
    const p = placeCard(ribbon, card, area, false, 'right');
    expect(p.placement).toBe('right');
    expect(p.left).toBe(40 + GAP);
    expect(p.top).toBe(254);
  });

  test('falls back to the usual order when it does not', () => {
    const p = placeCard(ribbon, card, area, false, 'left');
    expect(p.placement).toBe('below');
  });

  test('phones ignore sides they never use', () => {
    const phone: Area = { left: 0, top: 59, right: 390, bottom: 810 };
    const p = placeCard(
      { left: 296, top: 700, width: 49, height: 52 },
      card,
      phone,
      true,
      'right',
    );
    expect(p.placement).toBe('above');
  });
});

describe('shiftToFit', () => {
  // A phone with the keyboard up: 449px visible.
  const area: Area = { left: 0, top: 59, right: 390, bottom: 508 };

  test('moves the target down to make room above it', () => {
    const target = { left: 19, top: 232, width: 340, height: 121 };
    const shift = shiftToFit(target, 290, area);
    expect(shift).toBe(59 + MARGIN + 290 + GAP - 232);
    const moved = { ...target, top: target.top + (shift ?? 0) };
    expect(
      placeCard(moved, { width: 340, height: 290 }, area, true).placement,
    ).toBe('above');
  });

  test('moves the target up when that is shorter', () => {
    const target = { left: 19, top: 150, width: 340, height: 60 };
    const shift = shiftToFit(target, 300, area);
    expect(shift).toBeLessThan(0);
    const moved = { ...target, top: target.top + (shift ?? 0) };
    expect(
      placeCard(moved, { width: 340, height: 300 }, area, true).placement,
    ).toBe('below');
  });

  test('needs no move when the card fits', () => {
    const target = { left: 19, top: 120, width: 340, height: 60 };
    expect(shiftToFit(target, 300, area)).toBe(0);
  });

  test('gives up when target and card cannot both fit', () => {
    const target = { left: 19, top: 100, width: 340, height: 200 };
    expect(shiftToFit(target, 300, area)).toBeNull();
  });
});

describe('cardArea', () => {
  const screen: Area = { left: 0, top: 59, right: 390, bottom: 810 };
  const rect = (
    top: number,
    height: number,
  ): { left: number; top: number; width: number; height: number } => ({
    left: 0,
    top,
    width: 390,
    height,
  });

  test('lies between the header and the navigation bar', () => {
    expect(cardArea(screen, rect(59, 44), rect(740, 48))).toEqual({
      left: 0,
      top: 103,
      right: 390,
      bottom: 740,
    });
  });

  test('keeps room for a header that cannot be measured', () => {
    const area = cardArea(screen, null, null);
    expect(area.top).toBe(59 + HEADER_FALLBACK);
    expect(area.bottom).toBe(810);
  });

  test('does not trust a header or navigation bar in an odd place', () => {
    const odd = [rect(-60, 44), rect(500, 44), rect(0, 600)];
    odd.forEach((header) =>
      expect(cardArea(screen, header, null).top).toBe(59 + HEADER_FALLBACK),
    );
    expect(cardArea(screen, null, rect(0, 48)).bottom).toBe(810);
    expect(cardArea(screen, null, rect(900, 48)).bottom).toBe(810);
  });

  test('a button in the header can still be pointed at', () => {
    const area = cardArea(screen, rect(59, 44), null);
    const button = { left: 300, top: 62, width: 36, height: 36 };
    const card = { width: 340, height: 160 };
    const p = placeCard(button, card, area, true, undefined, screen);
    expect(p.placement).toBe('below');
    expect(p.top).toBeGreaterThanOrEqual(103 + MARGIN);
    expect(placeCard(button, card, area, true).placement).toBe('center');
  });

  test('a button in the navigation bar gets the card above it', () => {
    const area = cardArea(screen, rect(59, 44), rect(740, 48));
    const menu = { left: 320, top: 742, width: 40, height: 40 };
    const card = { width: 340, height: 160 };
    const p = placeCard(menu, card, area, true, undefined, screen);
    expect(p.placement).toBe('above');
    expect(p.top + card.height).toBeLessThanOrEqual(740 - MARGIN);
  });
});

describe('barPosition', () => {
  test("spans a phone's screen", () => {
    const area: Area = { left: 0, top: 103, right: 390, bottom: 500 };
    expect(barPosition(area, true)).toMatchObject({
      left: MARGIN,
      top: 103 + MARGIN,
      width: 390 - 2 * MARGIN,
    });
  });

  test('is centred and not too wide on a tablet', () => {
    const area: Area = { left: 0, top: 80, right: 1024, bottom: 700 };
    const p = barPosition(area, false);
    expect(p.width).toBe(BAR_MAX_WIDTH);
    expect(p.left).toBe((1024 - BAR_MAX_WIDTH) / 2);
  });
});

describe('leavesRoomForList', () => {
  // A tablet with the keyboard up, and a field in the middle of the rest.
  const area: Area = { left: 0, top: 24, right: 820, bottom: 700 };
  const field = { left: 100, top: 300, width: 400, height: 40 };
  const card = (
    left: number,
    top: number,
    height: number,
  ): { left: number; top: number; width: number; height: number } => ({
    left,
    top,
    width: 340,
    height,
  });

  test('with the card beside the list', () => {
    expect(leavesRoomForList(field, card(500, 350, 300), area)).toBe(true);
  });

  test('with enough room between the field and the card', () => {
    expect(leavesRoomForList(field, card(100, 590, 100), area)).toBe(true);
  });

  test('with enough room on the other side of the field', () => {
    expect(leavesRoomForList(field, card(100, 352, 300), area)).toBe(true);
    expect(leavesRoomForList(field, card(100, 30, 250), area)).toBe(true);
  });

  test('not when the card takes the room the list needs', () => {
    const landscape: Area = { ...area, bottom: 420 };
    const high = { ...field, top: 140 };
    expect(leavesRoomForList(high, card(100, 192, 200), landscape)).toBe(false);
  });

  test('with little room even without the card', () => {
    const low: Area = { ...area, top: 250, bottom: 420 };
    // Nothing is lost to a card on the side that is too small anyway.
    expect(leavesRoomForList(field, card(100, 252, 40), low)).toBe(true);
    expect(leavesRoomForList(field, card(100, 352, 60), low)).toBe(false);
  });
});

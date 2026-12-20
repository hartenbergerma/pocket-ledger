import {
  defaultIndex,
  rankMatches,
  SuggestItem as Item,
  withTypedValue,
} from './suggest-items';
import {
  onVisibleAreaChange,
  TOUR_CARD_MOVED,
  tourCardRect,
  visibleBounds,
} from './viewport';
import { FieldProps } from 'formik';
import Fuse from 'fuse.js';
import React from 'react';
import ReactDOM from 'react-dom';

// TODO: Consider switching from Fuse to Match-Sorter
// https://github.com/kentcdodds/match-sorter

// The list shows at most this tall (about seven entries) and scrolls.
const MAX_LIST_HEIGHT = 240;
// Below this much room under the field, the list opens above it if there is
// more room there.
const MIN_ROOM_BELOW = 120;
const MIN_LIST_WIDTH = 280;
// The list keeps clear of the tour's card if it still has this much room.
const MIN_ROOM_BESIDE_CARD = 90;

/**
 * TextSuggest is a text field with a list of suggestions that filters as the
 * user types (fuzzy, via Fuse). Values that start with the typed text come
 * first, then those with a word that does, then those containing it, then
 * fuzzy matches; among equally good matches the most used (`usage`) first.
 *
 * Suggestions come in up to two groups: `suggestions` first, then
 * `otherSuggestions` under their own heading. The account fields use this to
 * list the accounts that fit the chosen transaction type first without hiding
 * any other account.
 *
 * The list is rendered in a portal with fixed positioning and placed against
 * the part of the screen that is actually visible: below the field, or above
 * it when there is more room there (e.g. with the on-screen keyboard open). It
 * follows the field when the page scrolls or the keyboard opens or closes.
 */
export const TextSuggest: React.FC<
  {
    placeholder: string;
    suggestions: string[];
    otherSuggestions?: string[];
    // How often each value is used, to rank equally good matches.
    usage?: Map<string, number>;
    groupLabels?: [string, string];
    displayCount?: number;
    className?: string;
    ariaLabel?: string;
    // Open the list above the field whenever it fits there (used in the
    // bottom sheet on phones, where the free space is above the form).
    preferAbove?: boolean;
    inputRef?: (el: HTMLInputElement | null) => void;
    /**
     * newValueLabel makes the field free text: what the user typed is the
     * first row (e.g. `New payee "Amazon"`). It is highlighted, so Enter keeps
     * it, only if no suggestion starts with the typed text; otherwise the most
     * used of those is. With an empty field nothing is highlighted. Without
     * it, the best match is highlighted and Enter picks it.
     */
    newValueLabel?: string;
    /**
     * preferExisting highlights the new value only when no suggestion matches
     * the typed text, not even fuzzily; otherwise the best match is, and in an
     * empty field the most used (used for accounts, which are nearly always
     * existing).
     */
    preferExisting?: boolean;

    /**
     * onSelectValue is called whenever the user commits a value to the field,
     * either by choosing a suggestion (click or Enter) or by blurring the
     * input. It is used, for example, to pre-fill account fields when a payee
     * is entered.
     */
    onSelectValue?: (value: string) => void;

    /**
     * onEnter is called when Enter is pressed (without Ctrl/Cmd), with the
     * value the field holds afterwards: the highlighted suggestion if there
     * was one, otherwise the typed text. The form uses it to move on to the
     * next field. Moving the focus must wait until the field has re-rendered,
     * or its blur would commit the text typed before the suggestion was picked.
     */
    onEnter?: (value: string) => void;
    // The field works in any form, so the form's values stay unknown here.
  } & FieldProps<string, unknown>
> = (props): JSX.Element => {
  const displayCount = props.displayCount ?? 50;
  const freeText = props.newValueLabel !== undefined;
  const [currentValue, setCurrentValue] = React.useState(props.field.value);
  const [focused, setFocused] = React.useState(false);
  const [visible, setVisibility] = React.useState(false);
  // The row picked with the arrow keys or the mouse; null for the default
  // row, which follows the typed text (see defaultIndex).
  const [picked, setPicked] = React.useState<number | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);

  const allItems = React.useMemo<Item[]>(() => {
    const primary = props.suggestions.map((value): Item => ({
      value,
      group: 0,
    }));
    const seen = new Set(props.suggestions);
    const other = (props.otherSuggestions ?? [])
      .filter((value) => !seen.has(value))
      .map((value): Item => ({ value, group: 1 }));
    return [...primary, ...other];
  }, [props.suggestions, props.otherSuggestions]);

  const fuse = React.useMemo(
    () =>
      new Fuse(allItems, {
        keys: ['value'],
        threshold: 0.5,
        includeScore: true,
      }),
    [allItems],
  );

  const items = React.useMemo<Item[]>(() => {
    const query = (currentValue ?? '').trim();
    const scores = new Map<Item, number>();
    let matches = allItems;
    if (query !== '') {
      fuse.search(query).forEach((r) => scores.set(r.item, r.score ?? 1));
      // Fuse can miss text far into a long name, so keep every value that
      // contains the typed text as well.
      const needle = query.toLocaleLowerCase();
      matches = allItems.filter(
        (i) =>
          scores.has(i) || i.value.toLocaleLowerCase().includes(needle),
      );
    }
    // Keep the groups in order; rank within each group.
    const rank = (group: 0 | 1): Item[] =>
      rankMatches(
        matches.filter((i) => i.group === group),
        query,
        props.usage,
        scores,
      ).slice(0, displayCount);
    const ranked = [...rank(0), ...rank(1)];
    return freeText ? withTypedValue(ranked, allItems, query) : ranked;
  }, [currentValue, allItems, fuse, displayCount, freeText, props.usage]);

  const selectedIndex =
    picked === null
      ? defaultIndex(items, currentValue ?? '', freeText, props.preferExisting)
      : Math.min(picked, Math.max(items.length - 1, 0));

  // Keep the local input value in sync when the field value is changed
  // externally (e.g. the lines are pre-filled after a payee is selected).
  React.useEffect(() => {
    setCurrentValue(props.field.value);
  }, [props.field.value]);

  const commitValue = (newValue: string): void => {
    setCurrentValue(newValue);
    props.form.setFieldValue(props.field.name, newValue);
    props.onSelectValue?.(newValue);
  };

  // Place the list against the visible part of the screen.
  const position = React.useCallback(() => {
    const list = listRef.current;
    const input = inputRef.current;
    if (!list || !input) {
      return;
    }
    const anchor = input.closest<HTMLElement>('.ledger-field') ?? input;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(
      Math.max(rect.width, MIN_LIST_WIDTH),
      window.innerWidth - 16,
    );
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8),
    );
    let bounds = visibleBounds();
    // The tour's card says what to type: the list leaves it readable, unless
    // that leaves the list too little room.
    const card = tourCardRect();
    if (card && card.left < left + width && card.right > left) {
      const clear = {
        top:
          card.bottom <= rect.top
            ? Math.max(bounds.top, card.bottom)
            : bounds.top,
        bottom:
          card.top >= rect.bottom
            ? Math.min(bounds.bottom, card.top)
            : bounds.bottom,
      };
      const room =
        Math.max(clear.bottom - rect.bottom, rect.top - clear.top) - 6;
      if (room >= MIN_ROOM_BESIDE_CARD) {
        bounds = clear;
      }
    }
    const below = bounds.bottom - rect.bottom - 6;
    const above = rect.top - bounds.top - 6;
    list.style.maxHeight = `${MAX_LIST_HEIGHT}px`;
    const natural = Math.min(list.scrollHeight, MAX_LIST_HEIGHT);
    list.style.width = `${width}px`;
    list.style.left = `${left}px`;
    const wanted = Math.min(natural, MIN_ROOM_BELOW);
    const openAbove = props.preferAbove
      ? above >= wanted || above > below
      : below < wanted && above > below;
    if (openAbove) {
      const height = Math.min(natural, above);
      list.style.maxHeight = `${height}px`;
      list.style.top = `${rect.top - 4 - height}px`;
    } else {
      list.style.maxHeight = `${Math.max(below, 0)}px`;
      list.style.top = `${rect.bottom + 4}px`;
    }
  }, [props.preferAbove]);

  React.useLayoutEffect(() => {
    if (visible) {
      position();
    }
  }, [visible, items, position]);

  React.useEffect(() => {
    if (!visible) {
      return;
    }
    const update = (): void => position();
    const stop = onVisibleAreaChange(update);
    // Capture scrolls of any ancestor (the dashboard or the modal).
    window.addEventListener('scroll', update, true);
    activeDocument.addEventListener(TOUR_CARD_MOVED, update);
    return () => {
      stop();
      window.removeEventListener('scroll', update, true);
      activeDocument.removeEventListener(TOUR_CARD_MOVED, update);
    };
  }, [visible, position]);

  // Keep the highlighted suggestion in view while using the arrow keys.
  React.useEffect(() => {
    listRef.current
      ?.querySelector('.is-selected')
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const labels = props.groupLabels;
  const showHeadings =
    !!labels &&
    items.some((i) => i.group === 0) &&
    items.some((i) => i.group === 1);

  return (
    <>
      <div
        className={`ledger-suggest-input${
          props.className ? ` ${props.className}` : ''
        }`}
      >
        <input
          ref={(el) => {
            inputRef.current = el;
            props.inputRef?.(el);
          }}
          type="text"
          value={currentValue}
          placeholder={props.placeholder}
          aria-label={props.ariaLabel ?? props.placeholder}
          autoComplete="off"
          enterKeyHint="next"
          onChange={(e) => {
            setVisibility(true);
            setCurrentValue(e.target.value);
            // The list changes with the text, so go back to its default row.
            setPicked(null);
          }}
          onFocus={() => {
            setFocused(true);
            setVisibility(true);
            setPicked(null);
          }}
          onBlur={(e) => {
            setFocused(false);
            setVisibility(false);
            commitValue(e.target.value);
          }}
          onKeyDown={(e) => {
            switch (e.key) {
              case 'ArrowUp':
                setVisibility(true);
                setPicked(Math.max(selectedIndex - 1, 0));
                e.preventDefault();
                return;
              case 'ArrowDown':
                setVisibility(true);
                setPicked(
                  Math.min(selectedIndex + 1, Math.max(items.length - 1, 0)),
                );
                e.preventDefault();
                return;
              case 'Enter': {
                // Ctrl/Cmd+Enter is left to the form (save).
                if (e.ctrlKey || e.metaKey) {
                  return;
                }
                let value = currentValue;
                if (visible && items[selectedIndex] !== undefined) {
                  value = items[selectedIndex].value;
                  commitValue(value);
                  setVisibility(false);
                  e.preventDefault();
                }
                if (props.onEnter) {
                  e.preventDefault();
                  props.onEnter(value);
                }
                return;
              }
              case 'Escape':
                if (visible) {
                  // Close only the list; the form (or modal) stays open.
                  setVisibility(false);
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();
                }
                return;
            }
          }}
        />
        {focused && currentValue !== '' ? (
          <span
            className="ledger-suggest-clear"
            aria-label="Clear"
            role="button"
            // The clear is performed in onClick so it works with both mouse and
            // touch (mobile webviews do not reliably synthesize mousedown).
            // preventDefault on pointer/mouse down keeps focus on the input so
            // it does not blur and re-commit the old value first.
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              commitValue('');
              setVisibility(true);
              setPicked(null);
              inputRef.current?.focus();
            }}
          >
            ×
          </span>
        ) : null}
      </div>

      {visible && items.length > 0
        ? ReactDOM.createPortal(
            <div
              className="suggestion-container ledger-suggest-list"
              ref={listRef}
              style={{
                position: 'fixed',
                overflowY: 'auto',
                // Float above the modal (same layer Obsidian uses for menus).
                zIndex: 'var(--layer-menu, 9999)' as unknown as number,
              }}
              // Stop wheel and touch scroll events from bubbling to the modal so
              // only the suggestion list scrolls, not the window behind it.
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              {items.map((item, i) => (
                <React.Fragment
                  key={`${item.isNew ? 'new' : item.group}:${item.value}`}
                >
                  {showHeadings &&
                  labels &&
                  (i === 0 || items[i - 1].group !== item.group) ? (
                    <div className="ledger-suggest-group">
                      {labels[item.group]}
                    </div>
                  ) : null}
                  <div
                    className={
                      'suggestion-item' +
                      (i === selectedIndex ? ' is-selected' : '')
                    }
                    // Select on mousedown so it registers before the input's
                    // blur hides the list.
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitValue(item.value);
                      setVisibility(false);
                    }}
                    onMouseOver={() => setPicked(i)}
                  >
                    {item.isNew ? (
                      <span className="ledger-suggest-new">
                        <span className="ledger-suggest-new-label">
                          + {props.newValueLabel}
                        </span>{' '}
                        “{item.value}”
                      </span>
                    ) : (
                      item.value
                    )}
                  </div>
                </React.Fragment>
              ))}
            </div>,
            activeDocument.body,
          )
        : null}
    </>
  );
};

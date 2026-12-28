import { TagFilter } from './Tag';
import { ensureVisible, keyboardOpen, revealOnFocus } from './viewport';
import { Platform, setIcon } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

/**
 * SearchIcon is the magnifying-glass glyph used for the transaction search
 * control.
 */
const SearchIcon: React.FC<{ size?: number }> = ({
  size = 16,
}): JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const ToolbarStyle = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  /* It begins the section with the lists, which it belongs to. */
  margin: var(--size-4-6) 0 var(--size-4-2);

  /* Square icon buttons, shared by the search and add controls. */
  .ledger-icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    margin: 0;
    border-radius: var(--radius-m);
    flex-shrink: 0;
    -webkit-appearance: none;
    appearance: none;
  }

  /* Explicit size and display so the icon can't collapse on platforms with
     their own default svg/button styling (seen on iPad). */
  .ledger-icon-button svg {
    display: block !important;
    flex-shrink: 0;
    width: 18px !important;
    height: 18px !important;
  }

  /* The search control and (while the search is open) the tag filter share
     the main area on the left; the add button is pinned to the right of the
     first line. The tag filter sits beside the search bar when both fit and
     only wraps below it when they don't. */
  .ledger-toolbar-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .ledger-search {
    display: flex;
    flex: 0 0 auto;
  }

  /* As high as the icon buttons, so that it is level with the add button. */
  .ledger-search-bar {
    display: flex;
    flex: 1 1 auto;
    box-sizing: border-box;
    min-width: 0;
    height: 32px;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    background: var(--background-modifier-form-field);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
  }

  .ledger-search-bar svg {
    flex-shrink: 0;
    color: var(--text-muted);
  }

  .ledger-search-input {
    border: none;
    background: transparent;
    width: 100%;
    min-width: 0;
    height: 100%;
    margin: 0;
    padding: 0;
  }

  .ledger-search-input:focus {
    box-shadow: none;
  }

  .ledger-search-clear {
    flex-shrink: 0;
    margin: 0;
    /* Generous hit area; negative margins let it extend over the bar padding. */
    min-width: 36px;
    min-height: 32px;
    padding: 0 10px;
    margin: -4px -8px -4px 0;
    background: transparent;
    border: none;
    box-shadow: none;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 1.1em;
    line-height: 1;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    .ledger-search-clear:hover {
      color: var(--text-normal);
    }
  }

  /* Expanded search: a search bar that grows up to a comfortable width. */
  &.ledger-toolbar-search-open .ledger-search {
    flex: 1 1 220px;
    max-width: 320px;
  }

  /* The tag filter sits next to the search bar only if all of its pills fit
     there on one line: its flex basis is its unwrapped (one-line) width, so
     otherwise the whole filter moves to the line below, where it may shrink
     and wrap its pills. */
  .ledger-toolbar-tags {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* The tag filter supplies its own outer margin when standalone; inside the
     toolbar the toolbar owns the spacing, so drop it. */
  .ledger-toolbar-tags .ledger-tag-filter {
    margin: 0;
  }

  .ledger-toolbar-add {
    flex: 0 0 auto;
    margin: 0 0 0 auto;
  }

  /* Larger, easier touch targets for the icon buttons on mobile. */
  &.ledger-toolbar-mobile .ledger-icon-button {
    width: 40px;
    height: 40px;
  }

  &.ledger-toolbar-mobile .ledger-search-bar {
    height: 40px;
  }
`;

// The room kept below the search bar while the keyboard is up, so that the
// first results show as well.
const RESULTS_ROOM = 200;

const SearchControl: React.FC<{
  open: boolean;
  onOpen: () => void;
  onClear: () => void;
  onEscape: () => void;
  value: string;
  onChange: (value: string) => void;
}> = ({ open, onOpen, onClear, onEscape, value, onChange }): JSX.Element => {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  // Only focus the input when the user opened the search with its button, not
  // when it opens because a tag was clicked (which would pop up the keyboard
  // on mobile).
  const focusOnOpen = React.useRef(false);

  React.useEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      inputRef.current?.focus();
    }
  }, [open]);

  if (!open) {
    return (
      <div className="ledger-search">
        <button
          type="button"
          className="ledger-search-button ledger-icon-button"
          onClick={() => {
            focusOnOpen.current = true;
            onOpen();
          }}
          title="Search and filter transactions"
          aria-label="Search and filter transactions"
        >
          <SearchIcon size={18} />
        </button>
      </div>
    );
  }

  return (
    <div className="ledger-search">
      <div className="ledger-search-bar">
        <SearchIcon />
        <input
          ref={inputRef}
          type="text"
          className="ledger-search-input"
          placeholder="Search payee, memo or #tag…"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onEscape();
            }
          }}
        />
        <button
          type="button"
          className="ledger-search-clear"
          aria-label={value === '' ? 'Close search' : 'Clear search'}
          title={value === '' ? 'Close search' : 'Clear search'}
          // Keep focus in the input so the click never blurs (and closes) it.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onClear();
            inputRef.current?.focus();
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
};

/**
 * AddButton renders an icon button that opens the "Add to Ledger" form. It uses
 * the same "ledger" icon as the ribbon button in the Obsidian sidebar.
 */
const AddButton: React.FC<{ onClick: () => void }> = ({
  onClick,
}): JSX.Element => {
  const ref = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (ref.current) {
      setIcon(ref.current, 'ledger');
    }
  }, []);

  return (
    <button
      ref={ref}
      type="button"
      className="ledger-toolbar-add ledger-icon-button mod-cta"
      onClick={onClick}
      title="Add transaction"
      aria-label="Add transaction"
    />
  );
};

/**
 * TransactionToolbar renders the controls above the transaction and recurring
 * lists: a search/filter button on the left and an "Add to Ledger" button on the
 * right. The search bar and the tag filter open when the button is pressed or
 * whenever the search holds something (e.g. after clicking a tag pill on a
 * card). The search is the only filter: clicking a filter pill adds or
 * removes its `#tag` token. It only closes via × (or Escape) while the search
 * is empty; × and Escape on a non-empty search clear it first.
 */
export const TransactionToolbar: React.FC<{
  allTags: string[];
  search: string;
  onSearchChange: (value: string) => void;
  onToggleToken: (token: string) => void;
  onAdd: () => void;
}> = (props): JSX.Element => {
  const [open, setOpen] = React.useState(props.search !== '');
  const isEmpty = props.search === '';

  // Anything in the search (typed, or a tag clicked elsewhere) shows the bar,
  // so the user can see and remove the filter.
  React.useEffect(() => {
    if (!isEmpty) {
      setOpen(true);
    }
  }, [isEmpty]);

  // Keep the search bar above the on-screen keyboard while typing in it.
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    return revealOnFocus(root, () => {
      const bar = root.querySelector<HTMLElement>('.ledger-search-bar');
      if (bar?.contains(activeDocument.activeElement) && keyboardOpen()) {
        ensureVisible(bar, RESULTS_ROOM);
      }
    });
  }, []);

  const className = [
    'ledger-tx-toolbar',
    Platform.isMobile ? 'ledger-toolbar-mobile' : '',
    open ? 'ledger-toolbar-search-open' : '',
  ]
    .filter((c) => c)
    .join(' ');

  // × and Escape clear the search, or close it when it is already empty.
  const clearOrClose = (): void => {
    if (isEmpty) {
      setOpen(false);
    } else {
      props.onSearchChange('');
    }
  };

  return (
    <ToolbarStyle ref={rootRef} className={className}>
      <div className="ledger-toolbar-main">
        <SearchControl
          open={open}
          onOpen={() => setOpen(true)}
          onClear={clearOrClose}
          onEscape={clearOrClose}
          value={props.search}
          onChange={props.onSearchChange}
        />
        {open ? (
          <div className="ledger-toolbar-tags">
            <TagFilter
              allTags={props.allTags}
              search={props.search}
              onToggleToken={props.onToggleToken}
            />
          </div>
        ) : null}
      </div>
      <AddButton onClick={props.onAdd} />
    </ToolbarStyle>
  );
};

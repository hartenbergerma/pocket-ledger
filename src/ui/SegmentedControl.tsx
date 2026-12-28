import { Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

/** The space between the edge of the bar and its buttons. */
const PADDING = 3;

// One bar with several buttons, so that it is clear that only one of them can
// be selected. The doubled selectors outrank Obsidian's own mobile button
// styles. The details follow the last button: below it on mobile, where they
// take up the whole width, and beside it on desktop.
const Bar = styled.div<{ $mobile: boolean; $details: boolean }>`
  --ledger-segment-radius: calc(var(--radius-m) - ${PADDING}px);
  --ledger-segment-background: var(--interactive-normal);
  --ledger-segment-shadow: var(--input-shadow);

  display: flex;
  flex: none;
  ${({ $mobile }) =>
    $mobile ? 'flex-direction: column;' : 'flex-wrap: wrap;'}
  box-sizing: border-box;
  max-width: 100%;
  padding: ${PADDING}px;
  border-radius: var(--radius-m);
  background: var(--background-modifier-hover);

  /* There, Obsidian's buttons have almost the color of the bar. */
  .is-mobile.theme-light && {
    --ledger-segment-background: var(--background-primary);
    --ledger-segment-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
  }

  .ledger-segments {
    display: flex;
    gap: 2px;
    min-width: 0;
  }

  .ledger-segment-details {
    background: var(--ledger-segment-background);
    border-radius: ${({ $mobile }) =>
      $mobile
        ? `var(--ledger-segment-radius) 0
      var(--ledger-segment-radius) var(--ledger-segment-radius)`
        : `0 var(--ledger-segment-radius)
      var(--ledger-segment-radius) 0`};
  }

  && button {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    min-width: 0;
    height: ${({ $mobile }) => ($mobile ? 38 : 26)}px;
    min-height: 0;
    margin: 0;
    padding: 0 ${({ $mobile }) => ($mobile ? 4 : 14)}px;
    border: none;
    border-radius: var(--ledger-segment-radius);
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    white-space: nowrap;
    cursor: pointer;
  }

  && button.is-icon {
    flex: none;
    /* As tall as the buttons beside it in the title of a chart. */
    height: ${({ $mobile }) => ($mobile ? 34 : 26)}px;
    width: ${({ $mobile }) => ($mobile ? 44 : 38)}px;
    padding: 0;
  }

  && button[aria-pressed='true'] {
    background: var(--ledger-segment-background);
    box-shadow: ${({ $details }) =>
      $details ? 'none' : 'var(--ledger-segment-shadow)'};
    color: var(--text-normal);
    ${({ $mobile, $details }) =>
      !$details
        ? ''
        : $mobile
        ? 'border-bottom-left-radius: 0; border-bottom-right-radius: 0;'
        : 'border-top-right-radius: 0; border-bottom-right-radius: 0;'}
  }

  svg {
    display: block;
    flex-shrink: 0;
    width: 18px;
    height: 18px;
  }
`;

export interface Segment<T extends string> {
  id: T;
  label: string;
  /** The path of an icon that is shown instead of the label. */
  icon?: string;
}

/** SegmentedControl is a bar of buttons, one of which is selected. */
export const SegmentedControl = <T extends string>(props: {
  /** What is chosen here, for screen readers. */
  label: string;
  options: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Belongs to the last option and forms one area with it when selected. */
  details?: React.ReactNode;
}): JSX.Element => (
  <Bar
    $mobile={Platform.isMobile}
    $details={Boolean(props.details)}
    className="ledger-segmented"
    role="group"
    aria-label={props.label}
  >
    <div className="ledger-segments">
      {props.options.map(({ id, label, icon }) => (
        <button
          key={id}
          type="button"
          className={icon ? 'is-icon' : undefined}
          aria-label={icon ? label : undefined}
          aria-pressed={id === props.value}
          onClick={() => {
            if (id !== props.value) props.onChange(id);
          }}
        >
          {icon ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={icon} />
            </svg>
          ) : (
            label
          )}
        </button>
      ))}
    </div>
    {props.details && (
      <div className="ledger-segment-details">{props.details}</div>
    )}
  </Bar>
);

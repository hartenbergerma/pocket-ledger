import { Interval, intervalOptions, isReadableInterval } from '../date-utils';
import type { Moment } from 'moment';
import { Menu, Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

/** The interval of a chart, and how to change it (see useDateRange). */
export interface IntervalChoice {
  interval: Interval;
  /** The interval that suits the time frame best. */
  suggested: Interval;
  onChange: (interval: Interval) => void;
}

/** About what the labels beside a chart take up of its width. */
const VALUE_AXIS_WIDTH = 65;

const Heading = styled.div<{ $mobile: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin: 0 0 var(--size-4-2);
  font-weight: var(--font-semibold, 600);

  h2 {
    margin: 0;
  }

  /* The doubled selector outranks Obsidian's own mobile button styles. */
  && button.ledger-chart-interval {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: ${({ $mobile }) => ($mobile ? 40 : 32)}px;
    min-height: 0;
    margin: 0;
    padding: 0 ${({ $mobile }) => ($mobile ? 9 : 8)}px 0 12px;
    border-radius: var(--radius-m);
    font-weight: inherit;
    white-space: nowrap;
    cursor: pointer;
  }

  /* An interval other than the suggested one. */
  && button.ledger-chart-interval.is-chosen {
    box-shadow: inset 0 0 0 1.5px var(--interactive-accent);
  }

  .ledger-chart-interval svg {
    display: block;
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    opacity: 0.65;
  }

  /* The longest title and interval still fit side by side on small phones. */
  @media (max-width: 385px) {
    gap: 5px;
    font-size: 14px;

    && button.ledger-chart-interval {
      padding: 0 5px 0 7px;
      font-size: 14px;
    }
  }
`;

/**
 * ChartHeading is the title of a chart, which ends with a button for the
 * interval, e.g. "Profit and Loss [per month]". Its menu suggests the interval
 * that suits the time frame. Those with bars or points too narrow to tell apart
 * cannot be chosen.
 */
export const ChartHeading: React.FC<{
  startDate: Moment;
  endDate: Moment;
  choice: IntervalChoice;
  /** What stands for one interval in the chart. */
  mark: 'bar' | 'point';
}> = (props): JSX.Element => {
  const { interval, suggested, onChange } = props.choice;
  const name = (id: Interval): string =>
    intervalOptions.find((option) => option.id === id)?.label ?? '';

  const showMenu = (e: React.MouseEvent<HTMLButtonElement>): void => {
    const button = e.currentTarget;
    const width = (button.parentElement?.clientWidth ?? 0) - VALUE_AXIS_WIDTH;
    const menu = new Menu().setNoIcon();
    menu.addItem((item) =>
      item.setTitle(`One ${props.mark} per`).setIsLabel(true),
    );
    intervalOptions.forEach(({ id, label }) => {
      menu.addItem((item) =>
        item
          .setTitle(id === suggested ? `${label} (suggested)` : label)
          .setChecked(id === interval)
          .setDisabled(
            id !== suggested &&
              !isReadableInterval(id, props.startDate, props.endDate, width),
          )
          .onClick(() => onChange(id)),
      );
    });
    const { left, bottom, width: buttonWidth } = button.getBoundingClientRect();
    menu.showAtPosition(
      { x: left, y: bottom + 4, width: buttonWidth, overlap: true },
      button.ownerDocument,
    );
  };

  return (
    <Heading $mobile={Platform.isMobile} className="ledger-chart-heading">
      {props.children}
      <button
        type="button"
        className={`ledger-chart-interval${
          interval === suggested ? '' : ' is-chosen'
        }`}
        aria-haspopup="menu"
        onClick={showMenu}
      >
        per {name(interval).toLowerCase()}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
        </svg>
      </button>
    </Heading>
  );
};

import { DateRange, dateRangeOptions } from '../date-utils';
import { SegmentedControl } from './SegmentedControl';
import type { Moment } from 'moment';
import { Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

// In a narrow pane on desktop, the dates stand below the time frames as they do
// on mobile (see "Time frame" in styles.css).
const SelectorContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin: 0 0 var(--size-4-2);
  container-type: inline-size;

  .is-mobile & {
    align-items: stretch;
  }
`;

// The two dates stand inside the bar, so their fields have no frame of their
// own. The doubled selectors outrank Obsidian's styles for inputs.
const CustomDates = styled.div<{ $mobile: boolean }>`
  display: flex;
  align-items: center;
  height: ${({ $mobile }) => ($mobile ? 34 : 26)}px;
  color: var(--text-muted);
  ${({ $mobile }) => ($mobile ? '' : 'gap: 6px; padding-right: 8px;')}

  label {
    position: relative;
    display: flex;
    min-width: 0;
    height: 100%;
    ${({ $mobile }) => ($mobile ? 'flex: 1 1 0;' : '')}
  }

  && input {
    height: 100%;
    min-height: 0;
    min-width: 0;
    margin: 0;
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    box-shadow: none;
    color: var(--text-normal);
    ${({ $mobile }) =>
      $mobile
        ? 'width: 100%; padding: 0 0 0 20px; text-align: center;'
        : 'width: calc(24px + 6.8em); padding: 0 0 0 24px;'}
  }

  && input:focus-visible {
    box-shadow: inset 0 0 0 1.5px var(--interactive-accent);
  }

  /* About beside the centered date; taps go to the field below. */
  svg {
    position: absolute;
    top: calc(50% - 7px);
    left: calc(50% - 58px);
    width: 14px;
    height: 14px;
    opacity: 0.8;
    pointer-events: none;
  }
`;

/** DateField is one of the two dates. Desktop fields have their own icon. */
const DateField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = (props): JSX.Element => (
  <label>
    <input
      type="date"
      aria-label={props.label}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
    {Platform.isMobile && (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      </svg>
    )}
  </label>
);

export const DateRangeSelector: React.FC<{
  range: DateRange;
  setRange: (range: DateRange) => void;
  customStart: Moment;
  customEnd: Moment;
  onCustomDatesChange: (start: Moment, end: Moment) => void;
}> = (props): JSX.Element => {
  const [localStart, setLocalStart] = React.useState<string>(() =>
    props.customStart.format('YYYY-MM-DD'),
  );
  const [localEnd, setLocalEnd] = React.useState<string>(() =>
    props.customEnd.format('YYYY-MM-DD'),
  );

  // Push the new dates up as soon as the user has entered a valid range. There
  // is no apply button; the chart updates live just like the preset buttons.
  const update = (start: string, end: string): void => {
    const startMoment = window.moment(start, 'YYYY-MM-DD', true);
    const endMoment = window.moment(end, 'YYYY-MM-DD', true);
    if (
      startMoment.isValid() &&
      endMoment.isValid() &&
      !startMoment.isAfter(endMoment)
    ) {
      props.onCustomDatesChange(startMoment, endMoment);
    }
  };

  return (
    <SelectorContainer className="ledger-daterange-selectors">
      <SegmentedControl
        label="Time frame"
        options={dateRangeOptions}
        value={props.range}
        onChange={props.setRange}
        details={
          props.range === 'custom' && (
            <CustomDates $mobile={Platform.isMobile}>
              <DateField
                label="First day"
                value={localStart}
                onChange={(value) => {
                  setLocalStart(value);
                  update(value, localEnd);
                }}
              />
              –
              <DateField
                label="Last day"
                value={localEnd}
                onChange={(value) => {
                  setLocalEnd(value);
                  update(localStart, value);
                }}
              />
            </CustomDates>
          )
        }
      />
    </SelectorContainer>
  );
};

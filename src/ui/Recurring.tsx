import { TimedNote } from './TimedNote';
import React from 'react';
import styled from 'styled-components';

const weekdayLabels = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/**
 * RecurringFormValue holds the recurrence configuration as edited in the
 * transaction form. `enabled` controls whether the transaction is saved as a
 * recurring transaction.
 */
export interface RecurringFormValue {
  enabled: boolean;
  intervalCount: number;
  unit: 'week' | 'month';
  weekday: number; // 0 (Sun) - 6 (Sat), used when unit is 'week'
  dayOfMonth: number; // 1-31, used when unit is 'month'
  adjustToWorkday: boolean;
}

export const defaultRecurringValue: RecurringFormValue = {
  enabled: false,
  intervalCount: 1,
  unit: 'month',
  weekday: 1,
  dayOfMonth: 1,
  adjustToWorkday: false,
};

const ordinal = (n: number): string => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/**
 * IntervalChoice is one entry of the "Every …" dropdown.
 */
interface IntervalChoice {
  unit: 'week' | 'month';
  count: number;
  label: string;
}

const intervalLabel = (unit: 'week' | 'month', count: number): string => {
  if (unit === 'month' && count === 12) {
    return 'year';
  }
  return count === 1 ? unit : `${count} ${unit}s`;
};

/**
 * intervalChoices lists the intervals offered in the Repeat row: 1 to 4 weeks,
 * 1 to 11 months and a year (12 months). A schedule that already uses another
 * interval (say every 6 weeks) keeps it as an extra entry, so editing it never
 * changes it by accident.
 */
export const intervalChoices = (
  current: Pick<RecurringFormValue, 'unit' | 'intervalCount'>,
): IntervalChoice[] => {
  const choices: IntervalChoice[] = [
    ...[1, 2, 3, 4].map((count) => ({ unit: 'week' as const, count })),
    ...Array.from({ length: 12 }, (_unused, i) => ({
      unit: 'month' as const,
      count: i + 1,
    })),
  ].map((c) => ({ ...c, label: intervalLabel(c.unit, c.count) }));
  const listed = choices.some(
    (c) => c.unit === current.unit && c.count === current.intervalCount,
  );
  if (!listed) {
    choices.push({
      unit: current.unit,
      count: current.intervalCount,
      label: intervalLabel(current.unit, current.intervalCount),
    });
    choices.sort((a, b) =>
      a.unit === b.unit ? a.count - b.count : a.unit === 'week' ? -1 : 1,
    );
  }
  return choices;
};

/**
 * summarizeRecurrence renders a short human-readable description of a recurrence
 * such as "Every 2 weeks on Monday" or "Every month on the 15th".
 */
export const summarizeRecurrence = (value: RecurringFormValue): string => {
  const every = `Every ${intervalLabel(value.unit, value.intervalCount)}`;
  return value.unit === 'week'
    ? `${every} on ${weekdayLabels[value.weekday]}`
    : `${every} on the ${ordinal(value.dayOfMonth)}`;
};

/**
 * RecurringIcon renders the "two arrows circling each other" repeat glyph used
 * throughout the UI to denote recurring transactions.
 *
 * The feather "repeat" artwork fills its 24x24 box edge-to-edge, which makes it
 * read larger than other glyphs once scaled up. `padding` insets the glyph by
 * widening the viewBox (leaving space around the arrows) without changing the
 * rendered size, so the pill can size the icon to match the tag pills while
 * keeping the arrows from looking oversized.
 */
export const RecurringIcon: React.FC<{ size?: number; padding?: number }> = ({
  size = 16,
  padding = 4,
}): JSX.Element => (
  <svg
    className="ledger-recurring-icon"
    width={size}
    height={size}
    viewBox={`${-padding} ${-padding} ${24 + padding * 2} ${24 + padding * 2}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M17 1l4 4-4 4" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <path d="M7 23l-4-4 4-4" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);

const RecurringPillStyle = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  padding: 0px 7px;
  margin: 2px 3px 2px 0;
  font-size: 0.75em;
  line-height: 1.6;
  color: var(--text-muted);
  background: var(--background-secondary-alt);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  white-space: nowrap;
  vertical-align: middle;
  font-weight: normal;

  .ledger-recurring-icon {
    flex-shrink: 0;
    opacity: 0.75;
    margin: 0;
    fill: none;
    stroke: currentColor;
  }

  .ledger-recurring-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ledger-recurring-remove {
    flex-shrink: 0;
    margin-left: 1px;
    padding: 0 2px;
    border-radius: var(--radius-s);
    cursor: pointer;
    opacity: 0.8;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    .ledger-recurring-remove:hover {
      opacity: 1;
      background: var(--background-modifier-hover);
    }
  }

  &.clickable {
    cursor: pointer;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    &.clickable:not(.selected):hover {
      color: var(--text-normal);
      background: var(--background-modifier-hover);
    }
  }
  /* Brief feedback while a pill is being tapped or clicked. */
  &.clickable:not(.selected):active {
    color: var(--text-normal);
    background: var(--background-modifier-hover);
  }

  &.selected {
    color: var(--text-on-accent);
    background: var(--interactive-accent);
    border-color: var(--interactive-accent);
  }
`;

/**
 * RecurringPill renders a small pill with the recurring icon and an
 * optional label, mirroring how tags are displayed. When onClick is provided it
 * behaves as a button (e.g. to edit the recurrence or filter by it), and when
 * onRemove is provided it shows an "×" to clear the recurrence.
 */
export const RecurringPill: React.FC<{
  label?: string;
  title?: string;
  selected?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
}> = ({ label, title, selected, onClick, onRemove }): JSX.Element => {
  const className = [
    'ledger-recurring',
    onClick ? 'clickable' : '',
    selected ? 'selected' : '',
  ]
    .filter((c) => c)
    .join(' ');
  return (
    <RecurringPillStyle
      className={className}
      title={title || label || 'Recurring'}
      onClick={onClick}
      onMouseDown={onClick ? (e) => e.preventDefault() : undefined}
    >
      {/* The pill sizes the icon to line up with the tag pills; padding insets
          the edge-to-edge "repeat" glyph so its arrows aren't oversized. */}
      <RecurringIcon size={19} padding={6} />
      {label ? <span className="ledger-recurring-label">{label}</span> : null}
      {onRemove ? (
        <span
          className="ledger-recurring-remove"
          aria-label="Remove recurrence"
          role="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </span>
      ) : null}
    </RecurringPillStyle>
  );
};

/**
 * recurringDefaultsFor returns the recurrence a transaction on the provided
 * date (YYYY-MM-DD) starts with when Repeat is turned on: every month, on the
 * date's day of the month (and on its weekday, should the unit become weeks).
 */
export const recurringDefaultsFor = (
  iso: string,
  current: RecurringFormValue,
): RecurringFormValue => {
  const m = window.moment(iso, 'YYYY-MM-DD', true);
  return {
    ...current,
    intervalCount: 1,
    unit: 'month',
    dayOfMonth: m.isValid() ? m.date() : current.dayOfMonth,
    weekday: m.isValid() ? m.day() : current.weekday,
  };
};

const BriefcaseIcon = (): JSX.Element => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="2" y="7" width="20" height="14" rx="2" />
    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
  </svg>
);

const weekdayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const workdaysText =
  'Workdays only: dates on weekends and bank holidays move to the next working day.';

/**
 * RepeatChip turns the recurrence on and off. It sits in the form's chip row
 * like the Memo chip: dashed while off, highlighted while on.
 */
export const RepeatChip: React.FC<{
  on: boolean;
  onToggle: () => void;
}> = ({ on, onToggle }): JSX.Element => (
  <button
    type="button"
    className={`ledger-chip${on ? ' is-on' : ''}`}
    aria-pressed={on}
    title={on ? 'Stop repeating' : 'Make this a recurring transaction'}
    onClick={onToggle}
  >
    <RecurringIcon size={15} padding={2} />
    <span>Repeat</span>
  </button>
);

/**
 * RecurringField is the row that holds the schedule while Repeat is on:
 * "Every [month] on the [15th]" and the Workdays (briefcase) toggle. Changes
 * apply to the form right away; the form's own Save and Cancel keep or
 * discard them.
 *
 * The briefcase explains itself with a tooltip on desktop. Touch screens have
 * no tooltips, so there turning it on shows a short note under the row.
 */
export const RecurringField: React.FC<{
  value: RecurringFormValue;
  onChange: (value: RecurringFormValue) => void;
}> = ({ value, onChange }): JSX.Element => {
  const update = (patch: Partial<RecurringFormValue>): void =>
    onChange({ ...value, ...patch });
  const choices = intervalChoices(value);
  // Counts the taps that turned Workdays on, to show the note each time.
  const [workdaysTaps, setWorkdaysTaps] = React.useState(0);
  return (
    <>
      <div className="ledger-field ledger-repeat">
        <span className="ledger-repeat-word">Every</span>
        <select
          className="dropdown ledger-repeat-select"
          aria-label="Repeat every"
          value={`${value.unit}:${value.intervalCount}`}
          onChange={(e) => {
            const [unit, count] = e.target.value.split(':');
            update({
              unit: unit as 'week' | 'month',
              intervalCount: parseInt(count, 10),
            });
          }}
        >
          {choices.map((c) => (
            <option key={`${c.unit}:${c.count}`} value={`${c.unit}:${c.count}`}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="ledger-repeat-word">
          {value.unit === 'week' ? 'on' : 'on the'}
        </span>
        {value.unit === 'week' ? (
          <select
            className="dropdown ledger-repeat-select"
            aria-label="Weekday"
            value={value.weekday}
            onChange={(e) => update({ weekday: parseInt(e.target.value, 10) })}
          >
            {weekdayShort.map((label, i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </select>
        ) : (
          <select
            className="dropdown ledger-repeat-select"
            aria-label="Day of the month"
            value={value.dayOfMonth}
            onChange={(e) =>
              update({ dayOfMonth: parseInt(e.target.value, 10) })
            }
          >
            {Array.from({ length: 31 }, (_unused, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {ordinal(d)}
              </option>
            ))}
          </select>
        )}
        <span className="ledger-grow" />
        <button
          type="button"
          className={`ledger-repeat-workdays${value.adjustToWorkday ? ' is-on' : ''}`}
          aria-pressed={value.adjustToWorkday}
          // Obsidian shows the aria-label as the tooltip on desktop.
          aria-label={workdaysText}
          onClick={() => {
            const on = !value.adjustToWorkday;
            if (on && activeDocument.body.classList.contains('is-mobile')) {
              setWorkdaysTaps((n) => n + 1);
            }
            update({ adjustToWorkday: on });
          }}
        >
          <BriefcaseIcon />
        </button>
      </div>
      <TimedNote
        text={
          workdaysTaps > 0 && value.adjustToWorkday ? workdaysText : undefined
        }
        trigger={workdaysTaps}
      />
    </>
  );
};

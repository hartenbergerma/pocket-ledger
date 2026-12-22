import type { Direction } from '../form-utils';
import React from 'react';

/** What each direction of a line means, for labels and the tour. */
export const DIRECTION_NAME: Record<Direction, string> = {
  out: 'Outgoing',
  in: 'Incoming',
};

export const DIRECTION_MEANING: Record<Direction, string> = {
  out: 'money leaves this account',
  in: 'money arrives in this account',
};

/**
 * DirectionIcon is the icon in front of a line of the form: an arrow out of a
 * box for an outgoing line, an arrow into a box for an incoming one (drawn
 * like Obsidian's own line icons).
 */
export const DirectionIcon: React.FC<{ dir: Direction; size?: number }> = ({
  dir,
  size = 17,
}): JSX.Element => (
  <svg
    className="ledger-dir-icon"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {dir === 'out' ? (
      <>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="m16 17 5-5-5-5" />
        <path d="M21 12H9" />
      </>
    ) : (
      <>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <path d="m10 17 5-5-5-5" />
        <path d="M15 12H3" />
      </>
    )}
  </svg>
);

import React from 'react';
import styled from 'styled-components';

export const FlexContainer = styled.div`
  display: flex;
`;
export const FlexShrink = styled.div`
  flex-grow: 0;
  flex-shrink: 1;
`;
export const FlexFloatRight = styled.div`
  margin-left: auto;
  flex-shrink: 1;
`;
export const FlexMainContent = styled.div`
  flex-basis: auto;
  flex-grow: 1;
  flex-shrink: 1;
`;

export const DatePicker = styled.input`
  background: var(--background-modifier-form-field);
  border: 1px solid var(--background-modifier-border);
  color: var(--text-normal);
  padding: 5px 14px;
  border-radius: 4px;
  height: 30px;
`;

export const Button: React.FC<{
  className?: string;
  selected: boolean;
  action?: () => void;
}> = (props): JSX.Element => {
  const className = [props.className, props.selected ? 'mod-cta' : null]
    .filter((n) => n)
    .join(' ');
  return (
    <button className={className} onClick={props.action}>
      {props.children}
    </button>
  );
};

/**
 * HeadingWithNote places a heading and its note, in regular text size and
 * italics, on the same line, e.g. "Net Worth" and "Assets minus liabilities".
 */
export const HeadingWithNote = styled.div`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
`;

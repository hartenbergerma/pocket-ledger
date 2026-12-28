import styled from 'styled-components';

export const FlexFloatRight = styled.div`
  margin-left: auto;
  flex-shrink: 1;
`;

/**
 * SectionHeading places the heading of a list and its note, in small grey
 * italics, on the same line, e.g. "Transactions" and their dates.
 */
export const SectionHeading = styled.div`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 var(--size-4-2);
  margin: 0 0 var(--size-4-2);

  h2 {
    margin: 0;
  }

  i {
    color: var(--text-muted);
    font-size: var(--font-ui-small);
  }
`;

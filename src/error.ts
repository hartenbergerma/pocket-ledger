import { FileBlock, TransactionWithBlock } from './parser';

export type Error = TxError | ParseError;

export interface ParseError {
  message: string;
  error?: unknown;
  block: FileBlock;
}

export interface TxError {
  message: string;
  transaction: TransactionWithBlock;
}

/** The lines of the ledger file an error is about, counted from 1. */
export interface ErrorLines {
  first: number;
  last: number;
  /** The line the parser stopped at, if it says. */
  at?: number;
}

/**
 * errorLines tells which lines of the ledger file an error is about: those
 * of its block (a transaction, a directive), and the line the parser stopped
 * at if it says (nearley reports the token, its line counted in the block).
 */
export const errorLines = (error: Error): ErrorLines | undefined => {
  const block: FileBlock | undefined =
    'transaction' in error ? error.transaction.block : error.block;
  if (!block) {
    return undefined;
  }
  const first = block.firstLine + 1;
  const last = block.lastLine + 1;
  const cause = 'error' in error ? error.error : undefined;
  const token =
    typeof cause === 'object' && cause !== null && 'token' in cause
      ? (cause as { token?: { line?: unknown } }).token
      : undefined;
  const at =
    typeof token?.line === 'number' ? block.firstLine + token.line : undefined;
  return at !== undefined && at >= first && at <= last
    ? { first, last, at }
    : { first, last };
};

/** errorPlace words where an error is: "line 6" or "lines 5–7". */
export const errorPlace = (error: Error): string | undefined => {
  const lines = errorLines(error);
  if (!lines) {
    return undefined;
  }
  const one = lines.at ?? (lines.first === lines.last ? lines.first : null);
  return one !== null ? `line ${one}` : `lines ${lines.first}–${lines.last}`;
};

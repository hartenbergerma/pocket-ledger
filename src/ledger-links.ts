import { countLinks } from './attachment-utils';
import type { App, TFile } from 'obsidian';

type LinkCounts = Record<string, number>;

/**
 * LedgerLinks makes the links in the ledger file known to Obsidian.
 *
 * Obsidian reads links only from the notes it indexes, so it does not see those
 * in a .ledger file. When a note is deleted, it offers to delete the
 * attachments no other file links to, according to `resolvedLinks`: without an
 * entry for the ledger file, that includes receipts still in use.
 *
 * Links Obsidian found itself (when the ledger file is a note) are kept, and
 * only the missing ones are added.
 */
export class LedgerLinks {
  private readonly app: App;
  private readonly ledgerPath: () => string;

  /** The file whose entry is complemented, and the links in it. */
  private file: TFile | null = null;
  private path = '';
  private links = new Map<string, number>();

  /** Obsidian's own entry, and the one that replaced it. */
  private original: LinkCounts | undefined;
  private written: LinkCounts | undefined;

  private hasMissing = false;
  private lastRefresh = 0;

  constructor(app: App, ledgerPath: () => string) {
    this.app = app;
    this.ledgerPath = ledgerPath;
  }

  /** refresh reads the links from the configured ledger file again. */
  public async refresh(): Promise<void> {
    const refresh = ++this.lastRefresh;
    const file = this.app.metadataCache.getFirstLinkpathDest(
      this.ledgerPath(),
      '',
    );
    const links = countLinks(file ? await this.app.vault.read(file) : '');
    if (refresh !== this.lastRefresh) {
      return; // A later refresh has newer contents.
    }
    if (file?.path !== this.path) {
      this.restore();
    }
    this.file = file;
    this.path = file?.path ?? '';
    this.links = links;
    this.apply();
  }

  /**
   * onResolve is called when Obsidian has written its own entry for a file,
   * which replaces the one written here.
   */
  public onResolve(file: TFile): void {
    if (file === this.file) {
      this.apply();
    }
  }

  /**
   * onCreate is called when a file was added to the vault: it may be one the
   * ledger file already links to, e.g. when it is synced after the ledger.
   */
  public onCreate(): void {
    if (this.hasMissing) {
      this.apply();
    }
  }

  /** remove stops complementing the entry and puts Obsidian's own one back. */
  public remove(): void {
    this.lastRefresh++;
    this.restore();
    this.file = null;
    this.path = '';
    this.links = new Map();
    this.hasMissing = false;
  }

  private restore(): void {
    const { resolvedLinks } = this.app.metadataCache;
    // After a rename the entry is no longer at the old path: Obsidian has
    // moved it to the new one, where apply recognises it.
    if (!this.written || resolvedLinks[this.path] !== this.written) {
      return;
    }
    if (this.original) {
      resolvedLinks[this.path] = this.original;
    } else {
      delete resolvedLinks[this.path];
    }
    this.original = undefined;
    this.written = undefined;
  }

  private apply(): void {
    const { metadataCache, vault } = this.app;
    // Not for a deleted ledger file, whose links no longer count.
    if (!this.file || vault.getFileByPath(this.path) !== this.file) {
      return;
    }
    const { resolvedLinks } = metadataCache;
    if (resolvedLinks[this.path] !== this.written) {
      this.original = resolvedLinks[this.path];
    }
    const found: LinkCounts = {};
    this.hasMissing = false;
    for (const [link, count] of this.links) {
      const target =
        vault.getFileByPath(link) ??
        metadataCache.getFirstLinkpathDest(
          link.split(/[|#]/)[0].trim(),
          this.path,
        );
      if (target) {
        found[target.path] = (found[target.path] ?? 0) + count;
      } else {
        this.hasMissing = true;
      }
    }
    this.written = { ...found, ...this.original };
    resolvedLinks[this.path] = this.written;
  }
}

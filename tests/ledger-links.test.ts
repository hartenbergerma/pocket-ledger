import { countLinks } from '../src/attachment-utils';
import { LedgerLinks } from '../src/ledger-links';
import type { App, TFile } from 'obsidian';

const RECEIPT = 'attachments/ledger/2026-12-12 Shop.pdf';
const entry = (link: string): string => `2026-12-12 Shop ; [[${link}]]\n`;

interface Setup {
  add: (path: string, text?: string) => TFile;
  file: TFile;
  files: Map<string, TFile>;
  links: LedgerLinks;
  resolvedLinks: Record<string, Record<string, number>>;
  settings: { ledgerFile: string };
  texts: Map<TFile, string>;
}

/** A vault with the parts of Obsidian's link index the class relies on. */
const setup = (ledger: string, contents: string): Setup => {
  const files = new Map<string, TFile>();
  const texts = new Map<TFile, string>();
  const resolvedLinks: Record<string, Record<string, number>> = {};
  const add = (path: string, text = ''): TFile => {
    const file = { path } as TFile;
    files.set(path, file);
    texts.set(file, text);
    return file;
  };
  const getFileByPath = (path: string): TFile | null => files.get(path) ?? null;
  const app = {
    vault: {
      getFileByPath,
      read: (file: TFile) => Promise.resolve(texts.get(file)),
    },
    metadataCache: {
      resolvedLinks,
      getFirstLinkpathDest: (link: string) =>
        getFileByPath(link) ??
        [...files.values()].find((f) => f.path.endsWith(`/${link}`)) ??
        null,
    },
  } as unknown as App;
  const settings = { ledgerFile: ledger };
  const file = add(ledger, contents);
  const links = new LedgerLinks(app, () => settings.ledgerFile);
  return { add, file, files, links, resolvedLinks, settings, texts };
};

describe('countLinks()', () => {
  test('counts each link', () => {
    expect([...countLinks('a [[x y.pdf]] [[ b.jpg ]]\n[[x y.pdf]]')]).toEqual([
      ['x y.pdf', 2],
      ['b.jpg', 1],
    ]);
  });
});

describe('LedgerLinks', () => {
  test.each(['transactions.ledger', 'transactions.txt', 'transactions.md'])(
    'adds the links of %s',
    async (path) => {
      const v = setup(path, entry(RECEIPT));
      v.add(RECEIPT);
      await v.links.refresh();
      expect(v.resolvedLinks).toEqual({ [path]: { [RECEIPT]: 1 } });
    },
  );

  test('finds links with a short path, a heading or an alias', async () => {
    const v = setup('t.ledger', entry('2026-12-12 Shop.pdf#page=2|receipt'));
    v.add(RECEIPT);
    await v.links.refresh();
    expect(v.resolvedLinks['t.ledger']).toEqual({ [RECEIPT]: 1 });
  });

  test('adds the links again after Obsidian replaced the entry', async () => {
    const v = setup('t.ledger', entry(RECEIPT));
    v.add(RECEIPT);
    await v.links.refresh();
    v.resolvedLinks['t.ledger'] = {};
    v.links.onResolve(v.file);
    expect(v.resolvedLinks['t.ledger']).toEqual({ [RECEIPT]: 1 });
  });

  test('keeps the links Obsidian found and drops removed ones', async () => {
    const v = setup('t.md', entry(RECEIPT));
    v.add(RECEIPT);
    v.resolvedLinks['t.md'] = { 'note.md': 3 };
    await v.links.refresh();
    expect(v.resolvedLinks['t.md']).toEqual({ 'note.md': 3, [RECEIPT]: 1 });
    v.texts.set(v.file, '');
    await v.links.refresh();
    expect(v.resolvedLinks['t.md']).toEqual({ 'note.md': 3 });
  });

  test('adds a linked file that arrives after the ledger', async () => {
    const v = setup('t.ledger', entry(RECEIPT));
    await v.links.refresh();
    expect(v.resolvedLinks['t.ledger']).toEqual({});
    v.add(RECEIPT);
    v.links.onCreate();
    expect(v.resolvedLinks['t.ledger']).toEqual({ [RECEIPT]: 1 });
  });

  test('follows a renamed ledger file without keeping old links', async () => {
    const v = setup('t.ledger', entry(RECEIPT));
    v.add(RECEIPT);
    await v.links.refresh();
    // What Obsidian does on a rename.
    v.files.delete('t.ledger');
    v.file.path = 'new.ledger';
    v.files.set('new.ledger', v.file);
    v.resolvedLinks['new.ledger'] = v.resolvedLinks['t.ledger'];
    delete v.resolvedLinks['t.ledger'];
    v.settings.ledgerFile = 'new.ledger';
    await v.links.refresh();
    expect(v.resolvedLinks).toEqual({ 'new.ledger': { [RECEIPT]: 1 } });
    v.texts.set(v.file, '');
    await v.links.refresh();
    expect(v.resolvedLinks).toEqual({ 'new.ledger': {} });
  });

  test('covers only the configured file', async () => {
    const v = setup('t.ledger', entry(RECEIPT));
    v.add(RECEIPT);
    v.add('other.ledger', entry(RECEIPT));
    await v.links.refresh();
    expect(Object.keys(v.resolvedLinks)).toEqual(['t.ledger']);
    v.settings.ledgerFile = 'other.ledger';
    await v.links.refresh();
    expect(Object.keys(v.resolvedLinks)).toEqual(['other.ledger']);
  });

  test('does not bring back a deleted ledger file', async () => {
    const v = setup('t.ledger', entry(RECEIPT));
    v.add(RECEIPT);
    await v.links.refresh();
    v.files.delete('t.ledger');
    delete v.resolvedLinks['t.ledger'];
    v.links.onResolve(v.file);
    expect(v.resolvedLinks).toEqual({});
  });

  test("puts Obsidian's entry back when removed", async () => {
    const v = setup('t.md', entry(RECEIPT));
    v.add(RECEIPT);
    v.resolvedLinks['t.md'] = { 'note.md': 1 };
    await v.links.refresh();
    v.links.remove();
    expect(v.resolvedLinks).toEqual({ 't.md': { 'note.md': 1 } });
  });
});

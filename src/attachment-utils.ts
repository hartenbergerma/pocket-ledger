/**
 * Pure helpers for files attached (linked) to transactions. Kept free of
 * Obsidian imports so they can be unit tested.
 */

/** The subfolder of Obsidian's attachment folder used by default. */
export const DEFAULT_ATTACHMENT_SUBFOLDER = 'ledger';

const trimSlashes = (path: string): string =>
  path.replace(/^\/+/, '').replace(/\/+$/, '');

const joinPath = (...parts: string[]): string =>
  parts
    .map(trimSlashes)
    .filter((p) => p !== '' && p !== '.')
    .join('/');

const parentFolder = (path: string): string => {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(0, i) : '';
};

/**
 * resolveAttachmentFolder returns the vault folder attachments are saved to.
 *
 * A non-empty `setting` (the plugin setting) is used as is. Otherwise the
 * folder is Obsidian's attachment folder (`obsidianAttachmentPath`, the
 * `attachmentFolderPath` config value) plus `/ledger`, where Obsidian's value
 * may be empty or `/` (vault root), `./sub` (relative to the ledger file's
 * folder) or a plain folder path.
 */
export const resolveAttachmentFolder = (
  setting: string,
  obsidianAttachmentPath: string | undefined,
  ledgerFilePath: string,
): string => {
  if (setting.trim() !== '') {
    return joinPath(setting.trim());
  }
  const base = (obsidianAttachmentPath ?? '').trim();
  const resolvedBase =
    base === '.' || base.startsWith('./')
      ? joinPath(parentFolder(ledgerFilePath), base.slice(1))
      : joinPath(base);
  return joinPath(resolvedBase, DEFAULT_ATTACHMENT_SUBFOLDER);
};

/**
 * sanitizeFileName removes characters that would break a wikilink, a tag or a
 * path (and collapses whitespace).
 */
export const sanitizeFileName = (name: string): string =>
  name
    .replace(/[[\]#|^:\\/*?"<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** fileExtension returns the lowercased extension of a file name, or ''. */
export const fileExtension = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? name.slice(i + 1).toLowerCase() : '';
};

/**
 * attachmentFileName builds the name an attachment is saved under:
 * `YYYY-MM-DD Payee.ext`, using the original file's extension (`jpg` when it
 * has none, as happens with some camera captures).
 */
export const attachmentFileName = (
  date: string,
  payee: string,
  originalName: string,
): string => {
  const ext = sanitizeFileName(fileExtension(originalName)) || 'jpg';
  const base = sanitizeFileName(`${date} ${payee}`) || 'attachment';
  return `${base}.${ext}`;
};

/**
 * uniquePath returns `folder/name`, adding ` 1`, ` 2`, … before the extension
 * until `exists` reports the path as free.
 */
export const uniquePath = (
  folder: string,
  name: string,
  exists: (path: string) => boolean,
): string => {
  const ext = fileExtension(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  const make = (suffix: string): string =>
    joinPath(folder, `${base}${suffix}${ext ? `.${ext}` : ''}`);
  let candidate = make('');
  for (let i = 1; exists(candidate); i++) {
    candidate = make(` ${i}`);
  }
  return candidate;
};

/** linkBasename returns the file name part of a linked vault path. */
export const linkBasename = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1);

/**
 * renamedPath returns where `path` ends up after the file or folder `oldPath`
 * was renamed or moved to `newPath`: `newPath` itself, the same file inside the
 * renamed folder, or undefined when the rename does not affect `path`.
 */
export const renamedPath = (
  path: string,
  oldPath: string,
  newPath: string,
): string | undefined => {
  if (path === oldPath) {
    return newPath;
  }
  if (path.startsWith(`${oldPath}/`)) {
    return newPath + path.slice(oldPath.length);
  }
  return undefined;
};

/**
 * renameLinks rewrites the links (`[[path]]`) in a ledger file's contents after
 * a vault file or folder was renamed or moved from `oldPath` to `newPath`.
 * A link to `oldPath` itself, or to a file inside the folder `oldPath`, is
 * updated. It returns the new contents and how many links changed.
 */
export const renameLinks = (
  contents: string,
  oldPath: string,
  newPath: string,
): { contents: string; count: number } => {
  let count = 0;
  const updated = contents.replace(/\[\[([^\]]+)\]\]/g, (match, inner) => {
    const renamed = renamedPath((inner as string).trim(), oldPath, newPath);
    if (renamed === undefined) {
      return match;
    }
    count++;
    return `[[${renamed}]]`;
  });
  return { contents: updated, count };
};

/**
 * countLinks returns every link (`[[path]]`) in a ledger file's contents, with
 * how often it occurs.
 */
export const countLinks = (contents: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const [, inner] of contents.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const link = inner.trim();
    counts.set(link, (counts.get(link) ?? 0) + 1);
  }
  return counts;
};

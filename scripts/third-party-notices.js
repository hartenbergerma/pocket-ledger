import fs from 'fs';
import path from 'path';

// Licence texts of packages that do not ship one in their npm package.
const FALLBACK_DIR = 'licenses';

// monkey-around publishes no licence text anywhere, only "ISC" in its
// package.json, so its notice is the standard ISC text with its author.
const ISC = (holder) => `ISC License

Copyright (c) ${holder}

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.`;

const INLINE = { 'monkey-around': ISC('PJ Eby') };

const HEADER = `Pocket Ledger
Copyright (C) Tony Grosinger, Martin Hartenberger and contributors

This is a modified version of Ledger for Obsidian by Tony Grosinger
(https://github.com/tgrosinger/ledger-obsidian), changed by Martin Hartenberger
since June 13, 2026.

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License, version 3, as published by the
Free Software Foundation. It is distributed WITHOUT ANY WARRANTY; without even
the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

Licence:     https://www.gnu.org/licenses/gpl-3.0.html
Source code: https://github.com/hartenbergerma/pocket-ledger

This file includes the third-party packages below, under their own licences.`;

/** The folder and package.json of the package a bundled module belongs to. */
const findPackage = (file) => {
  let dir = path.dirname(file);
  while (dir !== path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest)) {
      const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      // Some packages have nested package.json files without a version.
      if (pkg.name && pkg.version) return { dir, pkg };
    }
    dir = path.dirname(dir);
  }
  throw new Error(`No package found for ${file}`);
};

const licenceText = ({ dir, pkg }) => {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^(licen[cs]e|notice|copying)/i.test(f))
    .sort()
    .map((f) => path.join(dir, f));
  const fallback = path.join(
    FALLBACK_DIR,
    `${pkg.name.replace('/', '__')}.txt`,
  );
  if (files.length === 0 && fs.existsSync(fallback)) files.push(fallback);
  if (files.length > 0) {
    return files.map((f) => fs.readFileSync(f, 'utf8').trim()).join('\n\n');
  }
  if (INLINE[pkg.name]) return INLINE[pkg.name];
  throw new Error(
    `${pkg.name} is bundled but has no licence text: add ${fallback}`,
  );
};

/**
 * A rollup plugin that puts the licence notices of every bundled package at the
 * top of the output. Obsidian downloads only main.js, manifest.json and
 * styles.css, so the notices have to be inside main.js to reach the users. The
 * build fails when a bundled package has no licence text.
 */
export default function thirdPartyNotices() {
  return {
    name: 'third-party-notices',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const packages = new Map();
        for (const id of Object.keys(chunk.modules)) {
          const file = id.replace(/^\0/, '').replace(/\?.*$/, '');
          if (!file.includes('node_modules')) continue;
          const found = findPackage(file);
          packages.set(`${found.pkg.name}@${found.pkg.version}`, found);
        }
        const notices = [...packages.keys()].sort().map((key) => {
          const found = packages.get(key);
          const rule = '-'.repeat(76);
          const title = `${key} (${found.pkg.license})`;
          return `${rule}\n${title}\n${rule}\n\n${licenceText(found)}`;
        });
        const comment = [HEADER, ...notices]
          .join('\n\n')
          .replace(/\r\n/g, '\n')
          .replace(/\*\//g, '* /');
        chunk.code = `/*!\n${comment}\n*/\n${chunk.code}`;
      }
    },
  };
}

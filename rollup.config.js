import babel from '@rollup/plugin-babel';
import commonjs from '@rollup/plugin-commonjs';
import json from '@rollup/plugin-json';
import replace from "@rollup/plugin-replace";
import resolve from '@rollup/plugin-node-resolve';
import typescript from '@rollup/plugin-typescript';
import thirdPartyNotices from './scripts/third-party-notices';
import { env } from "process";

const isProd = env.BUILD === 'production';

export default {
  input: 'src/main.ts',
  output: {
    dir: '.',
    // Inline source maps are useful while developing, but they roughly double
    // the size of the shipped main.js, so omit them from production builds.
    sourcemap: isProd ? false : 'inline',
    sourcemapExcludeSources: isProd,
    format: 'cjs',
    exports: 'default',
  },
  external: ['obsidian', 'fs', 'os', 'path'],
  plugins: [
    // Match the TypeScript plugin's source map output to the rollup output
    // setting above to avoid a warning (and unused work) in production builds.
    typescript({ sourceMap: !isProd, inlineSources: !isProd }),
    json(),
    resolve({
      browser: true,
    }),
    replace({
      // Without production, React's development build is bundled (larger, slower
      // and noisy in the console).
      "process.env.NODE_ENV": JSON.stringify(
        isProd ? 'production' : 'development',
      ),
      preventAssignment: true,
    }),
    babel({
      presets: ['@babel/preset-react', '@babel/preset-typescript'],
      babelHelpers: 'bundled',
    }),
    commonjs(),
    // Only in production: adding lines would shift the development source map.
    isProd && thirdPartyNotices(),
  ],
};

module.exports = {
  verbose: true,
  preset: 'ts-jest',
  transform: {
    '^.+\\.ts$': 'ts-jest',
    // Some of date-holidays' transitive dependencies (e.g. astronomia) ship as
    // ESM. Compile those JS files to CommonJS for the test runner.
    '^.+\\.js$': ['babel-jest', { presets: ['@babel/preset-env'] }],
  },
  // By default Jest does not transform anything under node_modules. Allow the
  // date-holidays dependency chain through so its ESM modules are compiled.
  transformIgnorePatterns: [
    '/node_modules/(?!(date-holidays|date-holidays-parser|date-chinese|date-easter|astronomia)/)',
  ],
  moduleFileExtensions: ['js', 'ts', 'tsx', 'cjs'],
  // The obsidian package has only types; the app provides the module at
  // runtime. Tests get a small stand-in instead.
  moduleNameMapper: {
    // This Jest version does not read the `exports` of a package.json, which
    // is the only way date-holidays and its dependencies name their files.
    '^(caldate|date-holidays-parser)$': '<rootDir>/node_modules/$1/lib/index.cjs',
    '^caldate/moment-timezone$':
      '<rootDir>/node_modules/caldate/lib/moment-timezone.cjs',
    '^date-holidays-parser/plugins$':
      '<rootDir>/node_modules/date-holidays-parser/lib/plugins/index.cjs',
    '^astronomia/data/([^/.]+)$':
      '<rootDir>/node_modules/astronomia/lib/data/$1.cjs',
    '^obsidian$': '<rootDir>/tests/mocks/obsidian.ts',
  },
  modulePathIgnorePatterns: ['yarn-cache'],
  setupFiles: ['<rootDir>/tests/setup.ts'],
};

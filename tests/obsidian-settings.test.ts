import { openObsidianSettings } from '../src/obsidian-settings';
import type { App } from 'obsidian';

const appWith = (setting: unknown): App => ({ setting }) as unknown as App;

describe('openObsidianSettings()', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  test('opens a page within a tab where Obsidian can', () => {
    const open = jest.fn();
    const openTabById = jest.fn();
    const openPagePath = jest.fn().mockReturnValue({});
    const app = appWith({ open, openTabById, openPagePath });
    expect(openObsidianSettings(app, 'interface', 'mobile-navbar')).toBe(true);
    expect(openPagePath).toHaveBeenCalledWith('interface', ['mobile-navbar']);
    expect(openTabById).not.toHaveBeenCalled();
  });

  test.each([
    ['is missing', undefined],
    ['finds nothing', () => null],
    [
      'fails',
      () => {
        throw new Error('changed');
      },
    ],
  ])('opens the tab if openPagePath %s', (_, openPagePath) => {
    const open = jest.fn();
    const openTabById = jest.fn();
    const app = appWith({ open, openTabById, openPagePath });
    expect(openObsidianSettings(app, 'interface', 'mobile-navbar')).toBe(true);
    expect(open).toHaveBeenCalled();
    expect(openTabById).toHaveBeenCalledWith('interface');
  });

  test('opens the settings even if tabs cannot be chosen', () => {
    const open = jest.fn();
    expect(openObsidianSettings(appWith({ open }), 'interface')).toBe(true);
    expect(open).toHaveBeenCalled();
  });

  test('does nothing without a settings window', () => {
    expect(openObsidianSettings(appWith(undefined), 'interface')).toBe(false);
  });
});

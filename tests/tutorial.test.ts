import type LedgerPlugin from '../src/main';
import { settingsWithDefaults } from '../src/settings';
import type * as TutorialModule from '../src/tutorial';
import type { TourStep } from '../src/ui/Tour';
import * as moment from 'moment';
import type { WorkspaceLeaf } from 'obsidian';

window.moment = moment;

// The dashboard and the windows need the app; the tour only needs to know
// that the view is one.
jest.doMock('../src/ledgerview', () => ({
  LedgerViewType: 'ledger',
  LedgerView: class {
    public textButton = null;
  },
}));
jest.doMock('../src/modals', () => ({ StartOwnLedgerModal: jest.fn() }));
// Loaded after that, which an import would not be.
const { resumeIndex, Tutorial } =
  require('../src/tutorial') as typeof TutorialModule;

const KEY = 'pocket-ledger-tutorial-step';

interface Fake {
  plugin: LedgerPlugin;
  tutorial: TutorialModule.Tutorial;
  leaf: WorkspaceLeaf;
  storage: Map<string, unknown>;
  settings: { tutorialIndex: number };
  /** Puts the dashboard's tab in the background, or back. */
  show: (shown: boolean) => void;
  /** The form that the add button opens; null if it does not open. */
  formOpens: (opens: boolean) => void;
}

const fake = (stored?: string, tutorialIndex = 0): Fake => {
  document.body.innerHTML = '';
  let visible = true;
  let opens = true;
  const containerEl = document.createElement('div');
  document.body.appendChild(containerEl);
  Object.assign(document.body, {
    createDiv: ({ cls }: { cls: string }) => {
      const el = document.createElement('div');
      el.className = cls;
      document.body.appendChild(el);
      return el;
    },
  });
  Object.assign(containerEl, { isShown: () => visible });
  const add = document.createElement('button');
  add.className = 'ledger-toolbar-add';
  add.getClientRects = () => [{}] as unknown as DOMRectList;
  add.addEventListener('click', () => {
    if (!opens || containerEl.querySelector('.ledger-form')) {
      return;
    }
    const form = document.createElement('div');
    form.className = 'ledger-form';
    form.getClientRects = () => [{}] as unknown as DOMRectList;
    containerEl.appendChild(form);
  });
  containerEl.appendChild(add);

  const storage = new Map<string, unknown>();
  if (stored !== undefined) {
    storage.set(KEY, stored);
  }
  const leaf = {
    view: { containerEl, getViewType: () => 'ledger' },
  } as unknown as WorkspaceLeaf;
  const handlers: (() => void)[] = [];
  const settings = settingsWithDefaults({ tutorialIndex });
  const plugin = {
    settings,
    app: {
      workspace: {
        on: (_: string, fn: () => void) => handlers.push(fn),
        getLeavesOfType: () => [leaf],
        getMostRecentLeaf: () => leaf,
      },
      vault: { getAbstractFileByPath: () => null },
      loadLocalStorage: (key: string) => storage.get(key) ?? null,
      saveLocalStorage: (key: string, value: unknown) =>
        value === null ? storage.delete(key) : storage.set(key, value),
    },
    sidebarButtons: {
      add: document.createElement('div'),
      dashboard: document.createElement('div'),
    },
    registerEvent: () => undefined,
    register: () => undefined,
    saveData: () => Promise.resolve(),
  } as unknown as LedgerPlugin;
  return {
    plugin,
    tutorial: new Tutorial(plugin),
    leaf,
    storage,
    settings,
    show: (shown) => {
      visible = shown;
      handlers.forEach((fn) => fn());
    },
    formOpens: (value) => {
      opens = value;
    },
  };
};

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

/** Longer than the dashboard gets to draw before a tour starts. */
const STARTED = 700;

const card = (): string | undefined =>
  document.querySelector<HTMLElement>('.ledger-tour-card')?.dataset.step;

const cardButton = (label: string): HTMLButtonElement =>
  Array.from(
    document.querySelectorAll<HTMLButtonElement>('.ledger-tour-card button'),
  ).find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  ) as HTMLButtonElement;

let current: Fake | null = null;
const start = (f: Fake): void => {
  current = f;
  f.tutorial.maybeStart(f.leaf);
};
afterEach(() => {
  current?.tutorial.reset();
  current = null;
});

describe('Tutorial', () => {
  test('starts at the beginning and keeps the step it is at', async () => {
    const f = fake();
    start(f);
    await wait(STARTED);
    expect(card()).toBe('welcome');
    cardButton('Start the tour').click();
    await wait(50);
    expect(card()).toBe('accounts');
    expect(f.storage.get(KEY)).toBe('accounts');
  });

  test('goes on at that step, also when it was done before', async () => {
    const f = fake('time-frame', -1);
    start(f);
    await wait(STARTED);
    expect(card()).toBe('time-frame');
  });

  test('stops in the background and goes on when it shows again', async () => {
    const f = fake('chart');
    start(f);
    await wait(STARTED);
    expect(card()).toBe('chart');
    f.show(false);
    expect(card()).toBeUndefined();
    expect(f.storage.get(KEY)).toBe('chart');
    f.show(true);
    await wait(STARTED);
    expect(card()).toBe('chart');
  });

  test('opens the form again for a step in it', async () => {
    const f = fake('account-names');
    start(f);
    await wait(STARTED + 200);
    expect(document.querySelectorAll('.ledger-form')).toHaveLength(1);
    expect(card()).toBe('account-names');
  });

  test('goes back to adding a transaction if the form does not open', async () => {
    const f = fake('extras');
    f.formOpens(false);
    start(f);
    await wait(STARTED);
    expect(card()).toBeUndefined();
    await wait(2100);
    expect(card()).toBe('add');
  });

  test('a step it does not know starts it from the beginning', async () => {
    start(fake('gone'));
    await wait(STARTED);
    expect(card()).toBe('welcome');
  });

  test('closing it is final', async () => {
    const f = fake('time-frame');
    start(f);
    await wait(STARTED);
    cardButton('End the tour').click();
    expect(card()).toBeUndefined();
    expect(f.storage.has(KEY)).toBe(false);
    expect(f.settings.tutorialIndex).toBe(-1);
    f.show(true);
    await wait(STARTED);
    expect(card()).toBeUndefined();
  });

  test('the command starts it from the beginning', async () => {
    const f = fake('chart');
    // As the command does, with the dashboard opening in between.
    f.tutorial.reset();
    start(f);
    f.tutorial.startSoon(f.leaf);
    await wait(STARTED);
    expect(document.querySelectorAll('.ledger-tour')).toHaveLength(1);
    expect(card()).toBe('welcome');
  });
});

describe('resumeIndex()', () => {
  const step = (id: string, more: Partial<TourStep> = {}): TourStep => ({
    id,
    title: id,
    body: null,
    ...more,
  });
  const steps = [
    step('welcome'),
    step('add'),
    step('form', { restore: () => false }),
    step('raw'),
    step('raw-open', { applies: () => false }),
  ];

  test('is the step itself, or the last before it that can be shown', () => {
    expect(steps.map((_, i) => resumeIndex(steps, i))).toEqual([0, 1, 1, 3, 3]);
  });

  test('is the first step for one that is not there', () => {
    expect(resumeIndex(steps, -1)).toBe(0);
  });
});

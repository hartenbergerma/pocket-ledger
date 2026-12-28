import { RESET_FORM_EVENT } from '../src/form-utils';
import type { TourStep } from '../src/ui/Tour';
import {
  ledgerReadyStep,
  pasteSteps,
  TutorialEnv,
  tutorialSteps,
} from '../src/ui/tutorialSteps';
import type { WorkspaceLeaf } from 'obsidian';
import * as React from 'react';
import * as ReactDOM from 'react-dom';

/**
 * The guard against changes in Obsidian: the tour has to work on a page that
 * has none of Obsidian's own buttons, or has them invisible (as on phones since
 * 1.16), as well as with all of them (older versions).
 */

type View = 'dashboard' | 'text';

const place = (el: HTMLElement, left = 10, top = 10): HTMLElement => {
  const r = { left, top, width: 40, height: 40, right: left + 40 };
  el.getBoundingClientRect = () => ({ ...r, bottom: top + 40 }) as DOMRect;
  el.getClientRects = () => [r] as unknown as DOMRectList;
  return el;
};

const button = (cls: string, parent: HTMLElement): HTMLElement => {
  const el = document.createElement('div');
  el.className = cls;
  parent.appendChild(el);
  return place(el);
};

interface Page {
  steps: TourStep[];
  step: (id: string) => TourStep;
  view: HTMLElement;
  pencil: HTMLElement;
  ribbon: HTMLElement[];
  showing: () => View;
  openObsidianSettings: jest.Mock;
}

const page = (mobile: boolean): Page => {
  document.body.className = mobile ? 'is-mobile is-phone' : '';
  document.body.innerHTML = '';
  const view = document.createElement('div');
  document.body.appendChild(view);
  let showing: View = 'dashboard';
  // Made by the plugin itself, but nowhere on the page yet.
  const pencil = place(document.createElement('div'));
  const ribbon = [0, 1].map(() => place(document.createElement('div')));
  const openObsidianSettings = jest.fn();
  const env: TutorialEnv = {
    leaf: { view: { containerEl: view } } as unknown as WorkspaceLeaf,
    ledgerFile: 'transactions.ledger',
    mobile,
    isDashboard: () => showing === 'dashboard',
    isRawLedger: () => showing === 'text',
    isExample: true,
    prefixes: {
      asset: 'Assets',
      liability: 'Liabilities',
      income: 'Income',
      expense: 'Expenses',
    } as TutorialEnv['prefixes'],
    currencySymbol: '$',
    hasAccount: () => false,
    textButton: () => pencil,
    ribbonButtons: () => ribbon,
    showAsText: () => {
      showing = 'text';
    },
    showDashboard: () => {
      showing = 'dashboard';
    },
    openObsidianSettings,
  };
  const steps = tutorialSteps(env);
  return {
    steps,
    step: (id) => steps.find((s) => s.id === id) as TourStep,
    view,
    pencil,
    ribbon,
    showing: () => showing,
    openObsidianSettings,
  };
};

const render = (step: TourStep): HTMLElement => {
  const root = document.createElement('div');
  const body = (
    typeof step.body === 'function' ? step.body() : step.body
  ) as React.ReactNode;
  ReactDOM.render(React.createElement(React.Fragment, null, body), root);
  return root;
};

const targets = (step: TourStep): HTMLElement[] => step.targets?.() ?? [];

const goThroughText = (p: Page): void => {
  const raw = p.step('raw');
  expect(raw.applies?.()).toBe(true);
  expect(raw.doneWhen?.()).toBe(false);
  raw.action?.run?.();
  expect(p.showing()).toBe('text');
  expect(raw.doneWhen?.()).toBe(true);

  const open = p.step('raw-open');
  expect(open.applies?.()).toBe(true);
  expect(open.doneWhen?.()).toBe(false);
  // Obsidian's own way back stays usable too, wherever it is in the view.
  expect(open.usable?.()).toEqual([p.view]);
  open.action?.run?.();
  expect(p.showing()).toBe('dashboard');
  expect(open.doneWhen?.()).toBe(true);
};

describe.each([
  ['a phone or tablet', true],
  ['a computer', false],
])("on %s, without any of Obsidian's buttons", (_, mobile) => {
  test('the card buttons open the file as text and return', () => {
    const p = page(mobile);
    expect(targets(p.step('raw'))).toEqual([]);
    expect(targets(p.step('raw-open'))).toEqual([]);
    goThroughText(p);
  });

  test('the last cards need nothing and name the commands', () => {
    const p = page(mobile);
    const step = p.step('anywhere');
    expect(targets(step)).toEqual([]);
    expect(step.action).toBeUndefined();
    const text = render(step).textContent ?? '';
    expect(text).toContain('Pocket Ledger: Add transaction');
    expect(text).toContain('Pocket Ledger: Open dashboard');
    expect(text).not.toContain('Native interface');
    expect(text).not.toContain('☰');
    expect(text.includes('obsidian://ledger')).toBe(mobile);
  });

  test('no step waits for one of them', () => {
    // A step without a button waits for the user: only for the form's own.
    const waiting = page(mobile).steps.filter((s) => s.action === null);
    expect(waiting.map((s) => s.id)).toEqual(['save']);
  });
});

test('the example starts with an empty form', () => {
  const p = page(false);
  const form = button('ledger-form', p.view);
  const reset = jest.fn();
  form.addEventListener(RESET_FORM_EVENT, reset);
  // Only this step: the others leave alone what the user entered.
  p.steps.filter((s) => s.id !== 'example').forEach((s) => s.onEnter?.());
  expect(reset).not.toHaveBeenCalled();
  p.step('example').onEnter?.();
  expect(reset).toHaveBeenCalledTimes(1);
});

describe('with buttons that are there but invisible', () => {
  test('they are neither highlighted nor described', () => {
    const p = page(true);
    document.body.classList.add('has-native-chrome');
    p.view.appendChild(p.pencil);
    const menu = button('mobile-navbar-action-menu', document.body);
    [p.pencil, menu].forEach((el) => (el.style.visibility = 'hidden'));
    // In a closed sidebar, beside the screen.
    p.ribbon.forEach((el) => document.body.appendChild(place(el, -300)));

    expect(targets(p.step('raw'))).toEqual([]);
    expect(targets(p.step('anywhere'))).toEqual([]);
    expect(render(p.step('anywhere')).textContent).not.toContain(
      'in this menu',
    );
    goThroughText(p);
  });

  test('a phone with its own navigation bar shows how to get them back', () => {
    const p = page(true);
    document.body.classList.add('has-native-chrome');
    const links = render(p.step('anywhere')).querySelectorAll('button');
    expect(Array.from(links).map((l) => l.textContent)).toEqual([
      'Open navigation settings',
      'Open interface settings',
    ]);
    const root = render(p.step('anywhere'));
    document.body.appendChild(root);
    root.querySelectorAll('button').forEach((b) => b.click());
    expect(p.openObsidianSettings.mock.calls).toEqual([
      ['interface', 'mobile-navbar'],
      ['interface'],
    ]);
  });

  test('a tablet does not', () => {
    const p = page(true);
    document.body.className = 'is-mobile is-tablet has-native-chrome';
    expect(render(p.step('anywhere')).textContent).not.toContain(
      'Native interface',
    );
  });
});

describe('with visible buttons, as in older versions', () => {
  test('a phone shows the menu of its navigation bar', () => {
    const p = page(true);
    p.view.appendChild(p.pencil);
    const menu = button('mobile-navbar-action-menu', document.body);
    expect(targets(p.step('raw'))).toEqual([p.pencil]);
    expect(targets(p.step('anywhere'))).toEqual([menu]);
    const text = render(p.step('anywhere')).textContent ?? '';
    expect(text).toContain('the sidebar buttons are in this menu');
    expect(text).not.toContain('Native interface');
    goThroughText(p);
  });

  test('a computer shows the sidebar', () => {
    const p = page(false);
    p.ribbon.forEach((el) => document.body.appendChild(el));
    expect(targets(p.step('anywhere'))).toEqual(p.ribbon);
    expect(render(p.step('anywhere')).textContent).toContain('in the sidebar');
  });
});

describe('the guide for pasting and the last card', () => {
  test('pasting ends with a button back to the dashboard', () => {
    let showing: View = 'text';
    const view = document.createElement('div');
    const steps = pasteSteps({
      leaf: { view: { containerEl: view } } as unknown as WorkspaceLeaf,
      isDashboard: () => showing === 'dashboard',
      isRawLedger: () => showing === 'text',
      hasText: () => true,
      showDashboard: () => {
        showing = 'dashboard';
      },
    });
    const back = steps[1];
    expect(targets(back)).toEqual([]);
    expect(back.usable?.()).toEqual([view]);
    back.action?.run?.();
    expect(back.doneWhen?.()).toBe(true);
  });

  test('the ledger button is only pointed at where it shows', () => {
    page(true);
    const sidebar = place(document.createElement('div'), -300);
    document.body.appendChild(sidebar);
    const step = ledgerReadyStep(document, true, () => sidebar);
    expect(targets(step)).toEqual([]);
    const add = button('ledger-toolbar-add', document.body);
    expect(targets(step)).toEqual([add]);
  });
});

import type { AccountPrefixes } from '../form-utils';
import {
  Direction,
  FILL_FORM_EVENT,
  FormFill,
  RESET_FORM_EVENT,
} from '../form-utils';
import { DirectionIcon } from './DirectionIcon';
import { InfoIcon } from './TimedNote';
import { TourStep } from './Tour';
import {
  ExampleLine,
  filledInAmount,
  guide,
  GuideFocus,
  GuideForm,
  Instruction,
  LineErrors,
  Mistakes,
  mistakes,
} from './tutorial-guide';
import { WorkspaceLeaf } from 'obsidian';
import React from 'react';

/** Labels of the plugin's buttons, which the tour names. */
export const ADD_RIBBON_LABEL = 'Add transaction';
export const DASHBOARD_RIBBON_LABEL = 'Open ledger dashboard';
export const RAW_VIEW_ACTION_LABEL = 'Switch to Markdown View';

/** The Ledger manual's section on declaring accounts. */
const LEDGER_ACCOUNTS_DOC =
  'https://ledger-cli.org/doc/ledger3.html#Keeping-it-Consistent';

/** A link that opens in the browser rather than in Obsidian's window. */
const ExternalLink: React.FC<{ href: string }> = ({ href, children }) => (
  <a className="external-link" href={href} target="_blank" rel="noopener">
    {children}
  </a>
);

export interface TutorialEnv {
  /** The leaf the tour started in, showing the dashboard. */
  leaf: WorkspaceLeaf;
  /** The configured ledger file's path. */
  ledgerFile: string;
  /** A phone or tablet: tap rather than click. */
  mobile: boolean;
  /** Whether the leaf shows the dashboard. */
  isDashboard: () => boolean;
  /** Whether the leaf shows the ledger file as text. */
  isRawLedger: () => boolean;
  /** Whether the ledger file is the example ledger. */
  isExample: boolean;
  /** The account prefixes set in the settings, for the examples. */
  prefixes: AccountPrefixes;
  /** The currency symbol set in the settings, for the example. */
  currencySymbol: string;
  /** The dashboard's pencil button, which shows the file as text. */
  textButton: () => HTMLElement | null;
  /** The plugin's buttons in Obsidian's sidebar. */
  ribbonButtons: () => HTMLElement[];
  /** Shows the ledger file as text, as the pencil button does. */
  showAsText: () => void;
  /** Shows the dashboard again after that. */
  showDashboard: () => void;
  /** Opens a tab of Obsidian's settings, or a page within it. */
  openObsidianSettings: (tab: string, page?: string) => void;
  /** Whether the ledger has the account already (ignoring case). */
  hasAccount: (account: string) => boolean;
}

const shown = (el: Element | null | undefined): el is HTMLElement =>
  !!el && el.isConnected && el.getClientRects().length > 0;

/**
 * onScreen tells whether the user can see a button in Obsidian's own interface
 * right now. Obsidian moves these about: they may be in a closed sidebar, or
 * still be on the page but invisible while the app draws its own instead. So
 * no step may depend on them: they are only highlighted where they show.
 */
const onScreen = (el: Element | null | undefined): el is HTMLElement => {
  if (!shown(el)) {
    return false;
  }
  const win = el.ownerDocument.defaultView ?? window;
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.left < win.innerWidth &&
    r.left + r.width > 0 &&
    r.top < win.innerHeight &&
    r.top + r.height > 0 &&
    win.getComputedStyle(el).visibility !== 'hidden'
  );
};

const BACK_TO_DASHBOARD = 'Back to the dashboard';

/** How to leave the ledger file shown as text, whatever Obsidian's buttons. */
const ReturnToDashboard = (): JSX.Element => (
  <p>
    To return to the dashboard, select <b>{BACK_TO_DASHBOARD}</b> here or switch
    the file to reading view.
  </p>
);

/** A tip at the end of a card, in the style of the form's (i) notes. */
const TourNote: React.FC = ({ children }) => (
  <p className="ledger-tour-note">
    <InfoIcon />
    <span>{children}</span>
  </p>
);

/** Phones only: the link that opens the form from the home screen. */
const HomeScreenTip = (): JSX.Element => (
  <TourNote>
    A home screen shortcut to <code>obsidian://ledger</code> opens the form for
    a new transaction directly.
  </TourNote>
);

/**
 * Phones only: how to reach the sidebar's buttons where Obsidian draws its own
 * navigation bar, which does not offer them.
 */
const NavigationBarTip: React.FC<{
  openSettings: (tab: string, page?: string) => void;
}> = ({ openSettings }) => (
  <>
    <p>For quicker access on your phone, you can:</p>
    <ul>
      <li>
        Add both commands to the navigation bar. Commands that do not fit are in
        its “•••” menu.{' '}
        <button
          type="button"
          className="ledger-tour-link"
          onClick={() => openSettings('interface', 'mobile-navbar')}
        >
          Open navigation settings
        </button>
      </li>
      <li>
        Turn off <b>Native interface</b> to restore the previous navigation bar
        and its ☰ menu.{' '}
        <button
          type="button"
          className="ledger-tour-link"
          onClick={() => openSettings('interface')}
        >
          Open interface settings
        </button>
      </li>
    </ul>
  </>
);

/** A direction icon as the form shows it, for the cards that explain it. */
const DirBadge: React.FC<{ dir: Direction; wrong?: boolean }> = ({
  dir,
  wrong,
}) => (
  <span
    className={`ledger-tour-dir${wrong ? ' is-wrong' : ''}`}
    aria-hidden="true"
  >
    <DirectionIcon dir={dir} size={14} />
  </span>
);

const wrongClass = (wrong: boolean | undefined): string =>
  wrong ? ' is-wrong' : '';

/**
 * A line of the example as the form shows it once entered. An empty amount
 * shows, faint, the amount the form fills in. The parts entered wrong in the
 * form are outlined in red.
 */
const ExampleRow = ({
  line,
  filledIn,
  wrong,
}: {
  line: ExampleLine;
  filledIn: number;
  wrong?: LineErrors;
}): JSX.Element => (
  <div className="ledger-tour-example-row">
    <DirBadge dir={line.dir} wrong={wrong?.dir} />
    <span
      className={`ledger-tour-example-account${wrongClass(wrong?.account)}`}
    >
      {line.account}
    </span>
    <span
      className={`ledger-tour-example-amount${
        line.amount === '' ? ' is-filled-in' : ''
      }${wrongClass(wrong?.amount)}`}
    >
      {line.amount === '' ? filledIn.toFixed(2) : line.amount}
    </span>
  </div>
);

/**
 * GuideBar is the slim bar's content: the payee or the line to complete
 * next, drawn as in the example, or what to do instead.
 */
const GuideBar = ({
  instruction: ins,
  filledIn,
  click,
  hasAccount,
}: {
  instruction: Instruction | null;
  filledIn: number;
  click: string;
  hasAccount: (account: string) => boolean;
}): JSX.Element | null => {
  if (!ins) {
    return null;
  }
  switch (ins.kind) {
    case 'payee':
      return (
        <>
          <div className="ledger-tour-short-note">Enter the payee:</div>
          <div className="ledger-tour-example" aria-label="The payee to enter">
            <div
              className={`ledger-tour-example-payee${wrongClass(ins.wrong)}`}
            >
              {ins.value}
            </div>
          </div>
        </>
      );
    case 'line': {
      const from = ins.want.dir === 'out' ? 'incoming' : 'outgoing';
      const to = ins.want.dir === 'out' ? 'outgoing' : 'incoming';
      // The restaurant's amount is left empty: only its account to enter.
      const enter = ins.want.amount === '' ? 'account' : 'account and amount';
      const note =
        ins.fix === 'dir'
          ? `${click} the icon to switch the line from ${from} to ${to}:`
          : ins.fix === 'amount' && ins.want.amount === ''
            ? 'You can leave the amount empty: the form fills it in.'
            : `Enter the ${ins.another ? 'next ' : ''}${enter}:`;
      // Enter takes a similar account rather than adding one.
      const newAccount = ins.fix === 'account' && !hasAccount(ins.want.account);
      return (
        <>
          <div className="ledger-tour-short-note">{note}</div>
          <div className="ledger-tour-example" aria-label="The line to enter">
            <ExampleRow line={ins.want} filledIn={filledIn} wrong={ins.wrong} />
          </div>
          {newAccount ? (
            <div className="ledger-tour-short-note is-after">
              To add the account, select <b>New account</b> in the suggestions.
            </div>
          ) : null}
        </>
      );
    }
    case 'add-line':
      return (
        <>
          <div className="ledger-tour-short-note">
            {click} <b>Add account</b> for the next line:
          </div>
          <div className="ledger-tour-example" aria-label="The next line">
            <ExampleRow line={ins.want} filledIn={filledIn} />
          </div>
        </>
      );
    case 'remove-line':
      return (
        <div className="ledger-tour-short-note">
          Remove the extra line with the × at its end.
        </div>
      );
  }
};

/** What the form holds and which of its fields has the focus. */
const readForm = (
  form: HTMLElement,
): { state: GuideForm; focus: GuideFocus } => {
  const rows = Array.from(
    form.querySelectorAll<HTMLElement>('.ledger-line-row[data-dir]'),
  );
  const value = (el: Element | null): string =>
    (el as HTMLInputElement | null)?.value ?? '';
  const state: GuideForm = {
    payee: value(form.querySelector('.ledger-payee input')),
    lines: rows.map((row) => ({
      dir: row.dataset.dir === 'in' ? 'in' : 'out',
      account: value(row.querySelector('.ledger-line input')),
      amount: value(row.querySelector('.ledger-line-amount input')),
    })),
  };
  const active = form.doc.activeElement;
  let focus: GuideFocus = null;
  if (active && form.contains(active)) {
    const row = active.closest<HTMLElement>('.ledger-line-row');
    const line = row ? rows.indexOf(row) : -1;
    if (active.closest('.ledger-payee')) {
      focus = { field: 'payee' };
    } else if (line !== -1) {
      focus = {
        field: active.closest('.ledger-line-amount') ? 'amount' : 'account',
        line,
      };
    }
  }
  return { state, focus };
};

/**
 * tutorialSteps returns the dashboard tour: a look around the dashboard,
 * adding a transaction (with where its accounts come from), the ledger file as
 * text, and the buttons that open all this from anywhere in Obsidian.
 */
export const tutorialSteps = (env: TutorialEnv): TourStep[] => {
  const view = (): HTMLElement => env.leaf.view.containerEl;
  const doc = (): Document => view().doc;
  const inView = (selector: string): HTMLElement[] => {
    const el = view().querySelector<HTMLElement>(selector);
    return shown(el) ? [el] : [];
  };

  // The form being filled in: the dashboard's own, or the Add window if the
  // user opened that instead. A window opens on top, so the last one wins.
  const form = (): HTMLElement | null => {
    const forms = Array.from(
      doc().querySelectorAll<HTMLElement>('.ledger-form'),
    ).filter(shown);
    return forms.length > 0 ? forms[forms.length - 1] : null;
  };
  const formOpen = (): boolean => form() !== null;
  const inForm = (selector: string) => (): HTMLElement[] => {
    const el = form()?.querySelector<HTMLElement>(selector);
    return shown(el) ? [el] : [];
  };

  const ribbonButtons = (): HTMLElement[] =>
    env.ribbonButtons().filter(onScreen);
  // The two below only choose the hint on the card about the sidebar's
  // buttons: the ☰ button of the phone's navigation bar, and whether the app
  // draws its own bar, without that button.
  const navbarMenu = (): HTMLElement[] => {
    const el = doc().querySelector<HTMLElement>('.mobile-navbar-action-menu');
    return onScreen(el) ? [el] : [];
  };
  const hasNativeNavbar = (): boolean =>
    doc().body.hasClass('has-native-chrome') && doc().body.hasClass('is-phone');

  const click = env.mobile ? 'Tap' : 'Click';
  const fileName = env.ledgerFile.split('/').pop() ?? env.ledgerFile;
  const { asset, liability, income, expense } = env.prefixes;
  const cur = env.currencySymbol;

  // The tour's example: dinner for two, paid by card with a tip in cash,
  // half of it owed by a friend. The empty amount, last, balances the
  // others. It is entered in this order.
  const example: FormFill = {
    payee: 'Riverside Bistro',
    lines: [
      { dir: 'out', account: `${asset}:Checking`, amount: '50.00' },
      { dir: 'out', account: `${asset}:Cash`, amount: '5.00' },
      { dir: 'in', account: `${liability}:Friends:Anna`, amount: '25.00' },
      { dir: 'in', account: `${expense}:Food:Restaurants`, amount: '' },
    ],
  };
  // How the example looks once entered: the restaurant's amount is the one
  // the form fills in. What is entered wrong in the form is outlined in red,
  // as in the slim bar.
  const examplePreview = (): JSX.Element => {
    const f = form();
    let wrong: Mistakes | null = null;
    if (f) {
      const { state, focus } = readForm(f);
      wrong = mistakes(example, state, focus);
    }
    return (
      <div className="ledger-tour-example" aria-label="The example as entered">
        <div className={`ledger-tour-example-payee${wrongClass(wrong?.payee)}`}>
          {example.payee}
        </div>
        {example.lines.map((line, i) => (
          <ExampleRow
            key={line.account}
            line={line}
            filledIn={filledInAmount(example)}
            wrong={wrong?.lines[i]}
          />
        ))}
      </div>
    );
  };
  // The example is entered once the form holds it exactly as the slim bar
  // asks for it (see guide): the payee, then each line in the example's
  // order with its account, direction and amount (the empty one may be typed
  // as well), and the lines balance.
  const exampleEntered = (): boolean => {
    const f = form();
    return (
      !!f &&
      guide(example, readForm(f).state, null) === null &&
      f.querySelector('.ledger-balance.is-balanced') !== null
    );
  };
  // Whether every amount was typed in, the one the form fills in as well.
  const allAmountsTyped = (): boolean => {
    const f = form();
    if (!f) {
      return false;
    }
    const { lines } = readForm(f).state;
    return lines.length > 0 && lines.every((l) => l.amount.trim() !== '');
  };
  const amountFields = (): HTMLElement[] =>
    Array.from(
      form()?.querySelectorAll<HTMLElement>('.ledger-line-amount') ?? [],
    ).filter(shown);
  const fillForm = (fill: FormFill): void => {
    form()?.dispatchEvent(
      new CustomEvent<FormFill>(FILL_FORM_EVENT, { detail: fill }),
    );
  };
  const isInitialBalancesForm = (): boolean =>
    !!form()?.querySelector('.is-initial-balances');

  // When the tour is taken up again in the form, the form is opened again,
  // for the cards about the example with the example filled in.
  let reopened = false;
  const reopenForm = (): boolean => {
    if (!formOpen() && !reopened) {
      reopened = true;
      inView('.ledger-toolbar-add')[0]?.click();
    }
    return formOpen();
  };
  const reopenExample = (): boolean => {
    if (!reopenForm()) {
      return false;
    }
    if (exampleEntered()) {
      return true;
    }
    fillForm(example);
    return false;
  };

  // The last card: on the example, where to start one's own ledger.
  const last: TourStep = env.isExample
    ? {
        id: 'explore',
        title: 'Explore the example',
        targets: () => inView('.ledger-example-banner .mod-cta'),
        // Start your own ledger opens a window: the tour is over then.
        doneWhen: () => doc().querySelector('.modal-container') !== null,
        body: (
          <>
            <p>
              This ledger contains example data. Add, edit or delete
              transactions, or edit the file as text.
            </p>
            <p>
              When you are ready, {click.toLowerCase()}{' '}
              <b>Start your own ledger</b> to start from scratch or to paste an
              existing ledger file.
            </p>
            <p>
              To see this tour again, run <b>Pocket Ledger: Start tutorial</b>{' '}
              from the command palette.
            </p>
          </>
        ),
      }
    : {
        id: 'done',
        title: 'You are all set',
        body: (
          <>
            <p>
              To see this tour again, run <b>Pocket Ledger: Start tutorial</b>{' '}
              from the command palette. Questions and suggestions are welcome in
              the{' '}
              <ExternalLink href="https://github.com/hartenbergerma/pocket-ledger/issues">
                GitHub issues
              </ExternalLink>
              .
            </p>
          </>
        ),
      };

  return [
    {
      id: 'welcome',
      title: 'Welcome to Pocket Ledger',
      body: (
        <p>
          This tour introduces the dashboard and shows how to add a transaction.
          All data is kept as plain text in your ledger file,{' '}
          <code>{fileName}</code>.
        </p>
      ),
      action: { label: 'Start the tour' },
    },
    {
      id: 'accounts',
      title: 'Your accounts',
      applies: env.isDashboard,
      // On phones the button opens the list of accounts below it.
      targets: () =>
        env.mobile
          ? [
              ...inView('.ledger-mobile-account-toggle'),
              ...inView('.ledger-account-list'),
            ]
          : inView('.ledger-account-list'),
      body: env.mobile ? (
        <p>
          Tap <b>Accounts</b> to see your net worth and your accounts. Select
          one or more accounts to see their chart and their transactions.{' '}
          <b>Clear</b> returns to the net worth.
        </p>
      ) : (
        <p>
          Your net worth and your accounts. Click an account to see its chart
          and its transactions, or select several to compare them. <b>Clear</b>{' '}
          returns to the net worth.
        </p>
      ),
    },
    {
      id: 'time-frame',
      title: 'Time frame',
      applies: env.isDashboard,
      targets: () => inView('.ledger-daterange-selectors'),
      body: (
        <p>
          Choose the time frame for the chart, the lists below it, and the
          income and expenses in the account list.
        </p>
      ),
    },
    {
      id: 'chart',
      title: 'Chart',
      applies: env.isDashboard,
      targets: () => inView('.ct-chart'),
      body: (
        <p>
          {click} a point or a bar to list the transactions behind it. {click}{' '}
          anywhere on the chart again to clear the selection.
        </p>
      ),
    },
    {
      id: 'add',
      title: 'Add a transaction',
      applies: () => env.isDashboard() || formOpen(),
      targets: () => inView('.ledger-toolbar-add'),
      doneWhen: formOpen,
      body: (
        <p>
          This button adds a transaction. {click} it to open the{' '}
          <b>Add to ledger</b> form.
        </p>
      ),
      action: {
        label: 'Open the form',
        run: () => inView('.ledger-toolbar-add')[0]?.click(),
      },
    },
    {
      id: 'date-and-payee',
      title: 'Date and payee',
      restore: reopenForm,
      applies: formOpen,
      targets: inForm('.ledger-form-top'),
      // The step before moves on as soon as the form is open.
      noBack: true,
      body: (
        <p>
          Here you enter the transaction date and the payee or transaction name.
          Pocket Ledger remembers which payees you used in the past and fills in
          the account fields based on your last transaction with them.
        </p>
      ),
      whileTyping: (
        <div className="ledger-tour-short-note">
          Enter the date and the payee.
        </div>
      ),
    },
    {
      id: 'outgoing-incoming',
      title: 'Transaction Accounts',
      restore: reopenForm,
      applies: formOpen,
      targets: inForm('.ledger-accounts'),
      body: (
        <>
          <p>
            Each line corresponds to an account and its outflow or inflow in
            this transaction. The icon in front shows the direction:
          </p>
          <div className="ledger-tour-dir-item">
            <DirBadge dir="out" />
            <span>
              <b>Outgoing:</b> an account the money comes from, such as a bank
              account or a credit card.
            </span>
          </div>
          <div className="ledger-tour-dir-item">
            <DirBadge dir="in" />
            <span>
              <b>Incoming:</b> an account it goes to, such as an expense
              category.
            </span>
          </div>
          <p>{click} an icon to switch the type of its line.</p>
        </>
      ),
      whileTyping: (
        <>
          <div className="ledger-tour-dir-item">
            <DirBadge dir="out" />
            <span>
              <b>Outgoing:</b> where the money comes from
            </span>
          </div>
          <div className="ledger-tour-dir-item">
            <DirBadge dir="in" />
            <span>
              <b>Incoming:</b> where it goes
            </span>
          </div>
        </>
      ),
    },
    {
      id: 'account-names',
      title: 'Account names',
      restore: reopenForm,
      applies: formOpen,
      targets: inForm('.ledger-accounts'),
      // The examples follow the account prefixes set in the settings.
      body: (
        <>
          <p>
            An account name starts with its account prefix, followed by more
            specific names, separated by colons:
          </p>
          <div className="ledger-tour-examples">
            <code>{asset}:Checking</code>
            <code>{expense}:Food:Groceries</code>
          </div>
          <p>
            A new account must start with one of the account prefixes set in
            Pocket Ledger’s settings, such as <code>{asset}</code>,{' '}
            <code>{liability}</code>, <code>{income}</code> or{' '}
            <code>{expense}</code>.
          </p>
        </>
      ),
      whileTyping: (
        <div className="ledger-tour-short-note">
          Start with an account prefix, e.g. <code>{asset}:Checking</code>. To
          add an account, select <b>New account</b>.
        </div>
      ),
    },
    {
      id: 'extras',
      title: 'Optional extras',
      restore: reopenForm,
      applies: formOpen,
      targets: inForm('.ledger-chips'),
      // The extras can be tried, with the fields they open: the schedule
      // below the total and the memo below each line. Windows and menus
      // they open stay usable too.
      usable: () => {
        const f = form();
        const fields = f
          ? Array.from(
              f.querySelectorAll<HTMLElement>('.ledger-repeat, .ledger-memo'),
            ).filter(shown)
          : [];
        return [...inForm('.ledger-chips')(), ...fields];
      },
      body: (
        <p>
          Add a tag, a repeat schedule, a memo, or attach a file or picture.
        </p>
      ),
    },
    {
      id: 'example',
      title: 'Transaction example',
      restore: reopenForm,
      // Initial balances have no payee or directions to try.
      applies: () => formOpen() && !isInitialBalancesForm(),
      targets: () => [
        ...inForm('.ledger-form-top')(),
        ...inForm('.ledger-accounts')(),
      ],
      doneWhen: exampleEntered,
      // Starts with an empty form, whatever was tried in the steps before (or,
      // after Back, in this one).
      onEnter: () => form()?.dispatchEvent(new CustomEvent(RESET_FORM_EVENT)),
      body: () => (
        <>
          <p>
            Dinner for two: you paid a {cur}50.00 bill by card and left a {cur}
            5.00 tip in cash. Your friend Anna owes you her half of the bill.
          </p>
          <p>
            Enter the transaction yourself as shown below, or{' '}
            {click.toLowerCase()} <b>Fill it in</b>.
          </p>
          {examplePreview()}
        </>
      ),
      action: { label: 'Fill it in', run: () => fillForm(example) },
      // On a phone, while typing: only what to enter next.
      whileTyping: () => {
        const f = form();
        if (!f) {
          return null;
        }
        const { state, focus } = readForm(f);
        return (
          <GuideBar
            instruction={guide(example, state, focus)}
            filledIn={filledInAmount(example)}
            click={click}
            hasAccount={env.hasAccount}
          />
        );
      },
    },
    {
      id: 'balanced',
      title: 'Balanced',
      restore: reopenExample,
      applies: () => formOpen() && !isInitialBalancesForm(),
      targets: inForm('.ledger-accounts'),
      // Only shown: the example stays as it is. With every amount typed in,
      // one of them may be deleted, to see the form fill it in.
      usable: () => (allAmountsTyped() ? amountFields() : []),
      body: () => (
        <>
          <p>
            In every transaction, the outgoing and the incoming amounts have to
            be equal: here, {cur}55.00 each.
          </p>
          <p>
            When the amount field of one account is left empty, the transaction
            will be automatically balanced.
          </p>
          {allAmountsTyped() ? (
            <TourNote>
              You entered all amounts yourself. You do not have to. Try it out
              by deleting one of the amounts.
            </TourNote>
          ) : null}
        </>
      ),
    },
    {
      id: 'total',
      title: 'Total',
      restore: reopenExample,
      applies: () => formOpen() && !isInitialBalancesForm(),
      targets: inForm('.ledger-total-row'),
      body: (
        <p>
          Pocket Ledger determines how a transaction affects you assets based on
          the accounts involved: You paid {cur}55.00, and Anna now owes you{' '}
          {cur}25.00. The dinner therefore cost you {cur}30.00.
        </p>
      ),
    },
    {
      id: 'save',
      title: 'Save it',
      restore: reopenExample,
      applies: formOpen,
      targets: inForm('.ledger-form-actions'),
      body: (
        <p>
          {click} <b>Add</b> to save the transaction to the ledger file, or{' '}
          <b>Cancel</b> to close the form without saving.
        </p>
      ),
      action: null,
      hint: (
        <>
          <b>Add</b> or <b>Cancel</b> to go on
        </>
      ),
    },
    {
      id: 'raw',
      title: 'Your ledger file',
      applies: () => env.isDashboard() || env.isRawLedger(),
      targets: () => [env.textButton()].filter(onScreen),
      doneWhen: env.isRawLedger,
      body: (
        <p>
          The ledger is a plain text file. The dashboard’s pencil button opens
          it as text.
        </p>
      ),
      action: { label: 'Open as text', run: env.showAsText },
    },
    {
      id: 'raw-open',
      title: 'Edit it as text',
      applies: env.isRawLedger,
      uncounted: true,
      noBack: true,
      atTop: true,
      // The file can be edited, and Obsidian's own buttons used.
      usable: () => [view()],
      doneWhen: env.isDashboard,
      body: (
        <>
          <p>
            This is all there is to your ledger. Add accounts on lines of their
            own, e.g. <code>account Expenses:Pets</code>, and the form suggests
            them. The Ledger manual explains{' '}
            <ExternalLink href={LEDGER_ACCOUNTS_DOC}>
              declaring accounts
            </ExternalLink>
            .
          </p>
          <p>
            You can also change any transaction here. Changes are saved as you
            type.
          </p>
          <ReturnToDashboard />
        </>
      ),
      action: { label: BACK_TO_DASHBOARD, run: env.showDashboard },
    },
    {
      id: 'anywhere',
      title: 'From anywhere in Obsidian',
      // Beside the sidebar's buttons rather than over the dashboard.
      prefer: 'right',
      // Only shown: the buttons open windows of their own.
      usable: () => [],
      // Phones may keep the sidebar's buttons in the navigation bar's menu.
      targets: () => {
        const menu = navbarMenu();
        return menu.length > 0 ? menu : ribbonButtons();
      },
      body: () => {
        if (navbarMenu().length > 0) {
          return (
            <>
              <p>
                On your phone, the sidebar buttons are in this menu. It contains{' '}
                <b>{ADD_RIBBON_LABEL}</b> and <b>{DASHBOARD_RIBBON_LABEL}</b>,
                available from any note.
              </p>
              <HomeScreenTip />
            </>
          );
        }
        if (ribbonButtons().length > 0) {
          return (
            <p>
              Use these buttons in the sidebar to add a transaction or open the
              dashboard from any note.
            </p>
          );
        }
        return (
          <>
            <p>
              To add a transaction or open the dashboard from any note, run{' '}
              <b>Pocket Ledger: Add transaction</b> or{' '}
              <b>Pocket Ledger: Open dashboard</b> from the command palette.
            </p>
            {hasNativeNavbar() ? (
              <NavigationBarTip openSettings={env.openObsidianSettings} />
            ) : null}
            {env.mobile ? <HomeScreenTip /> : null}
          </>
        );
      },
    },
    last,
  ];
};

export interface PasteEnv {
  /** The leaf showing the ledger file as text. */
  leaf: WorkspaceLeaf;
  isDashboard: () => boolean;
  isRawLedger: () => boolean;
  /** Whether the file shown as text holds anything yet. */
  hasText: () => boolean;
  /** Shows the dashboard again. */
  showDashboard: () => void;
}

/**
 * pasteSteps guide the user who chose to paste a ledger they already have:
 * paste it into the (emptied) file, then return to the dashboard. Each card
 * moves on once its step is done.
 */
export const pasteSteps = (env: PasteEnv): TourStep[] => {
  const view = (): HTMLElement => env.leaf.view.containerEl;
  const editor = (): HTMLElement[] => {
    const el = view().querySelector<HTMLElement>('.cm-content');
    return shown(el) ? [el] : [];
  };
  return [
    {
      id: 'paste',
      title: 'Paste your ledger',
      applies: env.isRawLedger,
      targets: editor,
      doneWhen: env.hasText,
      body: <p>Paste the contents of your Ledger or hledger file here.</p>,
      action: null,
    },
    {
      id: 'paste-return',
      title: 'Return to the dashboard',
      applies: () => env.isRawLedger() || env.isDashboard(),
      noBack: true,
      atTop: true,
      usable: () => [view()],
      doneWhen: env.isDashboard,
      body: (
        <>
          <p>Changes are saved automatically.</p>
          <ReturnToDashboard />
        </>
      ),
      action: { label: BACK_TO_DASHBOARD, run: env.showDashboard },
    },
  ];
};

/**
 * initialBalancesStep explains the initial balances form, which opens for the
 * first transaction of an empty ledger. It points at the lines and Add
 * account, and goes once Done (or the form) is closed.
 */
export const initialBalancesStep = (
  form: HTMLElement,
  mobile: boolean,
): TourStep => ({
  id: 'initial-balances',
  title: 'Add your accounts',
  applies: () => shown(form),
  targets: () => {
    const lines = form.querySelector<HTMLElement>('.ledger-accounts');
    return shown(lines) ? [lines] : [];
  },
  body: (
    <>
      <p>
        Enter all your accounts with their current balances. Use{' '}
        <b>Add account</b> to add more accounts.
      </p>
      <div className="ledger-tour-dir-item">
        <DirBadge dir="in" />
        <span>
          <b>Incoming:</b> money you have, such as the balance of a bank
          account.
        </span>
      </div>
      <div className="ledger-tour-dir-item">
        <DirBadge dir="out" />
        <span>
          <b>Outgoing:</b> money you owe, such as a credit card balance.
        </span>
      </div>
      <p>
        {mobile ? 'Tap' : 'Click'} an icon to switch the type of its line, or
        type the amount with a minus.
      </p>
      <p>You can edit these balances at any time.</p>
    </>
  ),
  whileTyping: (
    <>
      <div className="ledger-tour-short-note">
        Enter all your accounts with their current balances:
      </div>
      <div className="ledger-tour-dir-item">
        <DirBadge dir="in" />
        <span>
          <b>Incoming:</b> money you have
        </span>
      </div>
      <div className="ledger-tour-dir-item">
        <DirBadge dir="out" />
        <span>
          <b>Outgoing:</b> money you owe
        </span>
      </div>
    </>
  ),
});

/**
 * ledgerReadyStep ends the tutorial once the initial balances are saved. It
 * points at the dashboard's ledger button (or, without a dashboard, the
 * sidebar's).
 */
export const ledgerReadyStep = (
  doc: Document,
  mobile: boolean,
  sidebarButton: () => HTMLElement | null,
): TourStep => {
  const addButton = (): HTMLElement[] => {
    const inDashboard = Array.from(
      doc.querySelectorAll<HTMLElement>('.ledger-toolbar-add'),
    ).find(shown);
    return inDashboard ? [inDashboard] : [sidebarButton()].filter(onScreen);
  };
  return {
    id: 'ledger-ready',
    title: 'Your ledger is ready',
    targets: addButton,
    // Over once the button has opened the form.
    doneWhen: () =>
      Array.from(doc.querySelectorAll<HTMLElement>('.ledger-form')).some(shown),
    body: (
      <>
        <p>
          Your initial balances have been saved. {mobile ? 'Tap' : 'Click'} the
          ledger button to add a transaction.
        </p>
        {mobile ? <HomeScreenTip /> : null}
      </>
    ),
  };
};

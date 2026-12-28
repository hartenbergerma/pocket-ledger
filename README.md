# Pocket Ledger

Track your money in Obsidian, using the open [Ledger](https://www.ledger-cli.org) format in a plain text file in your vault. Pocket Ledger gives
you a dashboard with interactive charts, a user-friendly way to add and edit transactions (including recurring ones), as well as features like adding tags and attachments. No prior knowledge of Ledger is needed: a guided tour on an example ledger shows you around and helps you start your own.

![The Pocket Ledger desktop dashboard: accounts, net worth chart and transactions](resources/screenshots/desktop-1-dashboard.png)

![Pocket Ledger on a phone: the dashboard, and a grocery purchase paid in cash and by credit card being added](resources/screenshots/mobile.png)

## Features

### Dashboard

- Display your net worth, or balance changes of selected accounts over time
- Limit your view to last month, last year, all time or a custom range
- Show the chart per day, week, month, quarter or year; a suitable interval is suggested for each time frame
- Switch between the balance and the profit and loss of the selected accounts
- Click any point or bar in the chart to list the transactions behind it
- View your net worth and the balances of your accounts, with your income and expenses for the selected time frame
- Works on desktop, tablet and phone, with layouts that adapt to the space available

![Food, Transport and Utilities selected in the account list, their monthly spending as stacked bars, and October selected to list its transactions](resources/screenshots/desktop-2-spending-chart.png)

### Quick entry

- Quickly enter expenses, income and transfers from anywhere in your vault
- Smart, spelling-error tolerant suggestions based on your past entries
- Auto-fill of accounts for recurring payees
- Edit or delete any past transaction via the dashboard

![The add transaction form: a dinner at Luigi's Trattoria paid by credit card and in cash, the restaurant's amount filled in to balance, tagged date-night](resources/screenshots/desktop-3-add-transaction.png)

### Search and tags

- Typo-tolerant search over payees and memos
- Tag transactions (for example `#vacation`) and filter them by tag with one click

![The search set to #vacation by the tag filter, listing the four vacation transactions](resources/screenshots/search.png)

### Recurring transactions

- Mark transactions as recurring with a custom schedule
- Add or skip a due recurring transaction with one click
- Automatically shift recurring transactions due date to the next working day (optional)
- See your average monthly recurring income and expenses

![Recurring transactions with their schedules, the monthly averages, and a due subscription waiting to be added or skipped](resources/screenshots/desktop-4-recurring.png)

### Attachments

- Attach a receipt or document to a transaction: a file from your device, a photo, or a file already in your vault

### Plain text accounting

- Everything lives in one text file in your vault, compatible with [Ledger](https://ledger-cli.org) and
  [hledger](https://hledger.org) (see [How your data is stored](#how-your-data-is-stored))
- Already keep a Ledger file? Point Pocket Ledger at it and start with your
  whole history. Pocket Ledger follows the
  [Ledger journal format](https://ledger-cli.org/doc/ledger3.html#Journal-Format), but not all syntax is currently supported (Lines that can’t be read will be listed on the dashboard).
- When renaming or moving the ledger file (or an attached file) Pocket Ledger automatically updates the relevant settings and links
- View and track your finances on all your devices: your ledger is a file in your vault, so [Obsidian Sync](https://obsidian.md/sync) keeps it up to date everywhere (see [Syncing between devices](#syncing-between-devices))

## Getting started

1. Install Pocket Ledger from **Settings → Community plugins**, or copy `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/hartenbergerma/pocket-ledger/releases)
   into `.obsidian/plugins/pocket-ledger/` in your vault.
2. In the plugin settings, set your currency symbol and the filename you want for your ledger file (default: `ledger.md`). If the file already exists make sure that is either a valid ledger file or completely empty.
3. Open your ledger file. If the file doesn't exist yet, use the [**Open dashboard**](#commands) command, which will create it for you.
4. The first time you open your ledger dashboard, a tour shows you around and explains all important features. If you leave the ledger or close Obsidian during the tour, it continues at the same step the next time.

## Setting up your accounts

Ledger accounts consist of names separated by colons, from general to
specific (like `Expenses:Food:Groceries`). The first part is the **account
prefix**, which gives the account its **account type**. Pocket Ledger uses five
account types, with these account prefixes by default:

| Account prefix | Description                                                 | Example                   |
| -------------- | ----------------------------------------------------------- | ------------------------- |
| `Assets`       | Bank accounts, cash and other property                      | `Assets:Checking`         |
| `Liabilities`  | Debts owed by you or to you, such as credit cards and loans | `Liabilities:Credit Card` |
| `Income`       | Sources of income, such as salary                           | `Income:Salary`           |
| `Expenses`     | Spending categories                                         | `Expenses:Food:Groceries` |
| `Equity`       | Initial balances, adjustments, contributions, withdrawals   | `Equity:Opening Balances` |

To add an account simply use it in a transaction and make sure that it starts with one of the configured account prefixes. Want to use other names? Set the **account prefixes** in the settings.


Note: If you are already familiar with the ledger format you can also add accounts in the raw text file using an [account directive](https://hledger.org/2.0/hledger.html#account-directive). Account directives can be combined with a [`type:` tag](https://hledger.org/hledger.html#account-types), e.g. `account Spending  ; type: X`.
Declared types take precedence over the account prefixes from the settings, and subaccounts inherit them.

## Commands

| Command                         | What it does                                       |
| ------------------------------- | -------------------------------------------------- |
| Pocket Ledger: Add transaction  | Opens the form to add a transaction                |
| Pocket Ledger: Open dashboard   | Shows the dashboard for your ledger file           |
| Pocket Ledger: Start tutorial   | Starts the dashboard tour again                    |

To edit the ledger file as text, use the pencil icon at the top of the dashboard.
Switching back to reading view returns to the dashboard.

## Settings

- **Currency symbol**: e.g. `$` or `€`.
- **Ledger file**: the file Pocket Ledger reads, writes, and shows the dashboard for.
- **Attachment folder**: where attached files are saved. If left empty this defaults to a `/ledger` folder in Obsidian's configured attachment folder.
- **Account prefixes**: the first part of the account names of each account
  type (default `Assets`, `Expenses`, `Income`, `Liabilities`, `Equity`); see
  [Setting up your accounts](#setting-up-your-accounts). When a prefix is changed,
  Pocket Ledger offers to rename the accounts in the ledger file. It is recommended to back up the file before renaming.
- **Show equity accounts**: list equity accounts in the account list of the
  dashboard. Off by default, as most ledgers only use one for the initial balances.
- **Account name segments**: show account names in full in the dashboard, or only their last
  parts (`Groceries` instead of `Expenses:Food:Groceries`).
- **Bank days**: select your region so that recurring transactions can move from
  weekends and bank holidays to the next working day. Euro countries share one
  entry, **Euro area (SEPA)**.

## How your data is stored

Transactions are written in the usual Ledger format. Pocket Ledger keeps its
extras like attachments in comments to stay compatible with other ledger readers:

```ledger
; Account types, as in hledger, take precedence over the account prefixes
account Assets       ; type: A
account Expenses     ; type: X

; A recurring transaction (Ledger's periodic transaction syntax)
~ every 1st day of month    Maple Court Apartments    ; recur:k7m2p9qa next:2027-01-01 int:1 unit:month dom:1 workday:no
    Assets:Checking    $-1650.00
    Expenses:Housing:Rent

; A tag and an attachment live in the transaction's comment
2026-04-11 Hardware Hub    ; cordless drill #home [[Attachments/ledger/receipt.png]]
    Liabilities:Credit Card    $-149.00
    Expenses:Home:Tools
```

You can keep editing the file by hand or with other tools; the dashboard
updates when the file changes. Pocket Ledger handles the common parts of the
format (transactions, comments, aliases, account declarations and periodic
transactions).

New to plain text accounting? <https://plaintextaccounting.org> is a good
place to start.

## Syncing between devices

With [Obsidian Sync](https://obsidian.md/sync) your ledger is on all your
devices: add a purchase on your phone and see it on the dashboard on your laptop.

Obsidian Sync always syncs Markdown files, but files with other extensions, like `.ledger` or `.journal`, only when **Sync all other types** is enabled under
**Settings → Sync → Selective sync**. 
Turn it on on every device, or give your ledger file a `.md` extension.

## Credits

Pocket Ledger is a fork of [Ledger for Obsidian](https://github.com/tgrosinger/ledger-obsidian) by [Tony Grosinger](https://grosinger.net), which is now archived. Tony has
[approved](https://github.com/hartenbergerma/pocket-ledger/issues/13#issuecomment-8126691961) listing this fork in the Obsidian community directory. Pocket Ledger has been modified by Martin Hartenberger
since June 13, 2026; the [commit history](https://github.com/hartenbergerma/pocket-ledger/commits/main)
lists all changes.

## License and disclaimer

Pocket Ledger is licensed under [GPL-3.0](LICENSE).

Pocket Ledger is an independent open-source project. It is not affiliated with,
endorsed by or sponsored by Obsidian, the Ledger CLI and hledger projects, or any
other company or product with a similar name.

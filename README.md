# Pocket Ledger

Track your money in Obsidian, using the open [Ledger](https://www.ledger-cli.org) format in a plain text file you own. Pocket Ledger gives
you a dashboard with interactive charts, a user-friendly way to add and edit transactions (including recurring ones), as well as features like adding tags and attachments to you transactions.

![The Pocket Ledger desktop dashboard: accounts, net worth chart and transactions](resources/screenshots/dashboard.png)

![Pocket Ledger on a phone: the dashboard and the add transaction sheet](resources/screenshots/mobile.png)

## Features

### Dashboard

- Display your net worth, or the balance / profit and loss of selected accounts over time
- Limit your view to last month, last year, all time or a custom range
- Click any point or bar in the chart list the transactions behind it
- View all your accounts with their current balance
- Works on desktop, tablet and phone, with layouts that adapt to the space available

![Food and Transport picked in the account tree, their monthly spending as bars, and October clicked to list its transactions](resources/screenshots/account-chart.png)

### Quick entry

- Quickly enter expenses, income and transfers, with support for including multiple accounts
- Smart, spelling-error tolerant suggestions based on your past entries
- Auto-fill of accounts for recurring payees
- Support for editing or delete any transaction
- Record a purchase in seconds from your home screen with a shortcut to `obsidian://ledger`

![The add transaction form suggesting "Corner Grocery" for the misspelled "grocry"](resources/screenshots/add-transaction.png)

### Search and tags

- Typo-tolerant search over payees and memos
- Tag transactions (for example `#vacation`) and filter by them by tag with one click

![The search set to #vacation by the tag filter, listing the four vacation transactions](resources/screenshots/search.png)

### Recurring transactions

- Mark transactions as recurring with a custom shedule
- Add or skip a due recurring transaction with one click
- See your average monthly recurring income and expenses

![Recurring transactions with their schedules, the monthly averages, and a due subscription waiting to be added or skipped](resources/screenshots/recurring.png)

### Attachments

- Attach a receipt or document to a transaction: a file from your device, a photo (or the camera on your phone), or a file already in your vault

### Plain text you own

- Everything lives in one text file in your vault, readable by Ledger and
  hledger (see [How your data is stored](#how-your-data-is-stored))
- Already keep a Ledger file? Point Pocket Ledger at it and start with your
  whole history. The file follows the
  [Ledger journal format](https://ledger-cli.org/doc/ledger3.html#Journal-Format),
  so you can take it to Ledger, hledger or any other plain text accounting
  tool whenever you like
- When renaming or moving the ledger file (or an attached file) Pocket Ledger automatically updates the relavant settings and links
- View and track your finances on all your devices: your ledger is a file in your vault, so [Obsidian Sync](https://obsidian.md/sync) keeps it up to date everywhere (see [Syncing between devices](#syncing-between-devices))

## Getting started

1. Install Pocket Ledger from **Settings → Community plugins**. Until it is
   listed there, install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat)
   (`hartenbergerma/pocket-ledger`), or copy `main.js`, `manifest.json` and
   `styles.css` from the
   [latest release](https://github.com/hartenbergerma/pocket-ledger/releases)
   into `.obsidian/plugins/pocket-ledger/` in your vault.
2. In the plugin settings, set your currency symbol and the path of your ledger
   file (default: `transactions.ledger`). If the file doesn't exist yet, Pocket Ledger creates it with a short example.
3. Open the dashboard with the chart icon in the ribbon, or open the ledger
   file itself. When you open it for the first time a tutorial will be shown.

## Setting up your accounts

Ledger accounts consist of category names separated by colons, from general to specific (like
`Expenses:Food:Groceries`). Pocket Ledger supports five account types. Equity is
only used for opening balances, so unlike the other four it has no prefix
setting and its name doesn't matter. By default, the types use these top-level
names:

| Top level     | Description                                                 | Example                   |
| ------------- | ----------------------------------------------------------- | ------------------------- |
| `Assets`      | Bank accounts, cash and other property                      | `Assets:Checking`         |
| `Liabilities` | Debts owed by you or to you, such as credit cards and loans | `Liabilities:Credit Card` |
| `Income`      | Sources of income, such as salary                           | `Income:Salary`           |
| `Expenses`    | Spending categories                                         | `Expenses:Food:Groceries` |
| `Equity`      | Opening balances                                            | `Equity:Opening Balances` |

Want to use other names for your account types? Set the
**account prefixes** in the settings to your top-level names, or declare the
type of each top-level account in the ledger file using file with a `type:` tags (see [account types](https://hledger.org/hledger.html#account-types)):

Declared types take precedence over the prefixes, and subaccounts inherit
them.

Your net worth is the sum of the balances of all your asset and liability
accounts.

A transaction counts as income when it uses an `Income` account, as an expense
when it uses an `Expenses` account, and as a transfer otherwise (e.g. paying
off a credit card).


To start, record what you have today in one transaction against an equity
account:

```ledger
2026-01-01 Opening balances
    Assets:Checking            $3200.00
    Assets:Savings             $8500.00
    Liabilities:Credit Card    $-420.00
    Equity:Opening Balances
```

The last line has no amount, so it takes whatever balances the transaction.

An account shows up in the suggestions once a transaction uses it, or once you
declare it (`account Expenses:Pets`).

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
- **Account prefixes**: your top-level account names (default `Assets`,
  `Expenses`, `Income`, `Liabilities`); see
  [Setting up your accounts](#setting-up-your-accounts).
- **Account name segments**: show account names in full, or only their last
  parts (`Groceries` instead of `Expenses:Food:Groceries`).
- **Holiday country**: whose public holidays count when a recurring
  transaction is configured to only occur on working days.

## How your data is stored

Transactions are written in the usual Ledger format. Pocket Ledger keeps its
extras like attachments in comments to stay compatible with other ledger readers:

```ledger
; Account types, as in hledger, take precedence over the account prefixes
account Assets       ; type: A
account Expenses     ; type: X

; A recurring transaction (Ledger's periodic transaction syntax)
~ every 1st day of month    Maple Court Apartments    ; recur:k7m2p9qa next:2027-01-01 int:1 unit:month dom:1 workday:no
    Expenses:Housing:Rent    $1650.00
    Assets:Checking

; A tag and an attachment live in the transaction's comment
2026-04-11 Hardware Hub    ; cordless drill #home [[Attachments/ledger/receipt.png]]
    Expenses:Home:Tools    $149.00
    Liabilities:Credit Card
```

You can keep editing the file by hand or with other tools; the dashboard
updates when the file changes. Pocket Ledger handles the common parts of the
format (transactions, comments, aliases, account declarations and periodic
transactions). Lines it can't read are listed on the dashboard instead of being dropped.

New to plain text accounting? <https://plaintextaccounting.org> is a good
place to start.

## Syncing between devices

With [Obsidian Sync](https://obsidian.md/sync) your ledger is on all your
devices: add a purchase on your phone and and see it on the dashboard on your laptop.

Obsidian Sync always syncs Markdown files, but files with other extensions, like `.ledger` or `.journal`, only when **Sync all other types** is on under
**Settings → Sync → Selective sync**. 
Turn it on on every device, or give your ledger file the `.md` extension.

## Credits

Pocket Ledger is a fork of [Ledger for Obsidian](https://github.com/tgrosinger/ledger-obsidian)
by Tony Grosinger.

## License

[GPL-3.0](LICENSE)

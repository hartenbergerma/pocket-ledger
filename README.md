# Pocket Ledger

Track your money in Obsidian, using the open [Ledger](https://www.ledger-cli.org) format in a plain text file you own. Pocket Ledger gives
you a dashboard with interactive charts, a user-friendly way to add and edit transactions (including recurring ones), as well as features like adding tags and attachments to your transactions. No prior knowledge of Ledger is needed: a guided tour on an example ledger shows you around, then helps you start your own.

![The Pocket Ledger desktop dashboard: accounts, net worth chart and transactions](resources/screenshots/dashboard.png)

![Pocket Ledger on a phone: the dashboard and the add transaction sheet](resources/screenshots/mobile.png)

## Features

### Dashboard

- Display your net worth, or the balance or profit and loss of selected accounts over time
- Limit your view to last month, last year, all time or a custom range
- Click any point or bar in the chart to list the transactions behind it
- View all your accounts with their current balance
- Works on desktop, tablet and phone, with layouts that adapt to the space available

![Food and Transport picked in the account tree, their monthly spending as bars, and October clicked to list its transactions](resources/screenshots/account-chart.png)

### Quick entry

- Quickly enter expenses, income and transfers from anywhere in your vault
- Smart, spelling-error tolerant suggestions based on your past entries
- Auto-fill of accounts for recurring payees
- Edit or delete any past transaction via the dashboard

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

- Attach a receipt or document to a transaction: a file from your device, a photo, or a file already in your vault

### Plain text accounting

- Everything lives in one text file in your vault, compatible with Ledger and
  hledger (see [How your data is stored](#how-your-data-is-stored))
- Already keep a Ledger file? Point Pocket Ledger at it and start with your
  whole history. Pocket Ledger follows the
  [Ledger journal format](https://ledger-cli.org/doc/ledger3.html#Journal-Format), but not all syntax is currently supported.
- When renaming or moving the ledger file (or an attached file) Pocket Ledger automatically updates the relavant settings and links
- View and track your finances on all your devices: your ledger is a file in your vault, so [Obsidian Sync](https://obsidian.md/sync) keeps it up to date everywhere (see [Syncing between devices](#syncing-between-devices))

## Getting started

1. Install Pocket Ledger from **Settings → Community plugins**, or copy `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/hartenbergerma/pocket-ledger/releases)
   into `.obsidian/plugins/pocket-ledger/` in your vault.
2. In the plugin settings, set your currency symbol and the filename you want for your ledger file (default: `transactions.ledger`). If the file already exists make sure that is either a valid ledger file or completely empty.
3. Open your ledger file. If the file doesn't exist yet, use the [`open ledger`](#commands) command, which will create it for you.
4. The first time you open your ledger dashborad, a tour shows you around and explain all important features.

## Setting up your accounts

Ledger accounts consist of names separated by colons, from general to
specific (like `Expenses:Food:Groceries`). The first part is the **account
prefix**, which gives the account its **account type**. Pocket Ledger uses four
account types, with these account prefixes by default:

| Account prefix | Description                                                 | Example                   |
| -------------- | ----------------------------------------------------------- | ------------------------- |
| `Assets`       | Bank accounts, cash and other property                      | `Assets:Checking`         |
| `Liabilities`  | Debts owed by you or to you, such as credit cards and loans | `Liabilities:Credit Card` |
| `Income`       | Sources of income, such as salary                           | `Income:Salary`           |
| `Expenses`     | Spending categories                                         | `Expenses:Food:Groceries` |

Want to use other names? Set the **account prefixes** in the settings, or
declare the account types in the ledger file 

A new account must start with one of the configured account prefixes, or have a declared type. However, accounts already in the ledger file are always accepted, so a ledger you paste can be edited as it is.
To add an account simply use it in a transaction, 

If you are already familiar with the ledger format you can also add accounts in the raw text file using an [account directive](https://hledger.org/2.0/hledger.html#account-directive). Account directives can be combined with with a `type:` tag, e.g. `account Spending  ; type: X` (see [account types](https://hledger.org/hledger.html#account-types)). 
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
  type (default `Assets`, `Expenses`, `Income`, `Liabilities`); see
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

Obsidian Sync always syncs Markdown files, but files with other extensions, like `.ledger` or `.journal`, only when **Sync all other types** is enabled under
**Settings → Sync → Selective sync**. 
Turn it on on every device, or give your ledger file a `.md` extension.

## Credits

Pocket Ledger is a fork of [Ledger for Obsidian](https://github.com/tgrosinger/ledger-obsidian)
by Tony Grosinger.

## License

[GPL-3.0](LICENSE)

import { PREFIX_SETTING, prefixError, PrefixType } from './account-prefix';
import { accountPrefixes, tidyPrefix } from './form-utils';
import { supportedCountries } from './holidays';
import LedgerPlugin from './main';
import { ISettings } from './settings';
import {
  debounce,
  normalizePath,
  PluginSettingTab,
  SettingDefinition,
  SettingDefinitionItem,
} from 'obsidian';

type SettingKey = keyof ISettings;

/**
 * The "Account name segments" choices: dropdown key, stored number, label.
 * The keys are words rather than the numbers themselves because an object
 * lists integer-like keys first and in ascending order, which would shuffle
 * the choices.
 */
const segmentChoices: [string, number, string][] = [
  ['full', 0, 'Full name'],
  ['last-3', 3, 'Last 3 segments'],
  ['last-2', 2, 'Last 2 segments'],
  ['last-1', 1, 'Last segment'],
];

const prefixDesc = (example: string, alias: string): string =>
  `The account prefix used for grouping ${example.toLowerCase()} accounts. ` +
  'If you use aliases in your Ledger file, this must be the unaliased ' +
  `account prefix, e.g. "${example}" instead of "${alias}"`;

export class SettingsTab extends PluginSettingTab {
  private readonly plugin: LedgerPlugin;

  /**
   * Text settings are saved on every keystroke. Re-reading the ledger file,
   * which some settings (e.g. the account prefixes) change, waits until the
   * typing pauses.
   */
  private readonly refreshLedgerSoon = debounce(
    () => this.plugin.refreshLedgerFile(),
    500,
    true,
  );

  constructor(plugin: LedgerPlugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }

  public getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
    return [
      {
        name: 'Currency symbol',
        desc: 'Prefixes all transaction amounts',
        control: { type: 'text', key: 'currencySymbol', placeholder: '$' },
      },
      {
        name: 'Ledger file',
        desc:
          'Path in the Vault to your Ledger file. Any file extension is ' +
          'supported (e.g. .ledger or .md). NOTE: If you use Obsidian Sync ' +
          'with a non-Markdown extension, you must enable "Sync all other ' +
          'types".',
        control: {
          type: 'text',
          key: 'ledgerFile',
          placeholder: 'transactions.ledger',
          // Any extension is allowed; only require a non-empty path.
          validate: (value) =>
            value.trim() === '' ? 'Enter the path of your ledger file.' : '',
        },
      },
      {
        name: 'Attachment folder',
        desc:
          'Folder where pictures and files linked to transactions are saved. ' +
          'Leave empty to use Obsidian\'s attachment folder + "/ledger".',
        control: {
          type: 'text',
          key: 'attachmentFolder',
          placeholder: this.plugin.attachmentFolder(true),
        },
      },
      {
        type: 'group',
        heading: 'Account prefixes',
        items: [
          {
            name: 'How accounts are grouped',
            desc:
              'Accounts are grouped into a hierarchy by separating the parts ' +
              'with a colon, e.g. "Expenses:Food:Groceries". The prefixes ' +
              'below tell which accounts are assets, liabilities, ' +
              'expenses, income and equity. Accounts declared in the ledger file ' +
              'with an account directive and a "type:" tag (e.g. "account ' +
              'Cash  ; type: A") use their declared type instead.',
          },
          this.prefixSetting('asset', 'Assets', 'a'),
          this.prefixSetting('liability', 'Liabilities', 'l'),
          this.prefixSetting('expense', 'Expenses', 'e'),
          this.prefixSetting('income', 'Income', 'i'),
          this.prefixSetting('equity', 'Equity', 'q'),
          {
            name: 'Show equity accounts',
            desc:
              'Lists equity accounts, such as the one used for the initial ' +
              'balances, in the account list of the dashboard.',
            control: { type: 'toggle', key: 'showEquityAccounts' },
          },
          {
            name: 'Account name segments',
            desc:
              'How much of each account name the transaction and recurring ' +
              'lists and the chart legend show, counted in segments (the ' +
              'parts between colons) from the end. e.g. for ' +
              '"Expenses:Housing:Rent", 2 segments show "Housing:Rent" and ' +
              '1 segment shows "Rent".',
            control: {
              type: 'dropdown',
              key: 'accountNameSegments',
              options: Object.fromEntries(
                segmentChoices.map(([key, , label]) => [key, label]),
              ),
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'Recurring transactions',
        items: [
          {
            name: 'Bank days',
            desc:
              'Region whose bank days are used when a recurring transaction ' +
              'is set to move onto the next working day.',
            control: {
              type: 'dropdown',
              key: 'holidayCountry',
              options: Object.fromEntries(
                supportedCountries.map((country) => [
                  country.code,
                  country.name,
                ]),
              ),
            },
          },
        ],
      },
    ];
  }

  public getControlValue(key: string): unknown {
    const settings = this.plugin.settings;
    if (key === 'accountNameSegments') {
      const choice = segmentChoices.find(
        ([, segments]) => segments === settings.accountNameSegments,
      );
      return (choice ?? segmentChoices[0])[0];
    }
    return settings[key as SettingKey];
  }

  public async setControlValue(key: string, value: unknown): Promise<void> {
    const settings = this.plugin.settings;
    const text = typeof value === 'string' ? value : '';
    switch (key) {
      case 'ledgerFile':
        settings.ledgerFile = normalizePath(text.trim());
        break;
      case 'attachmentFolder': {
        // Empty means the default folder; normalizePath would turn it into
        // the vault root.
        const folder = text.trim();
        settings.attachmentFolder = folder === '' ? '' : normalizePath(folder);
        break;
      }
      case 'accountNameSegments':
        settings.accountNameSegments =
          segmentChoices.find(([choice]) => choice === text)?.[1] ?? 0;
        break;
      case 'showEquityAccounts':
        settings.showEquityAccounts = value === true;
        break;
      case 'currencySymbol':
      case 'holidayCountry':
        settings[key] = text;
        break;
      default:
        return;
    }
    await this.plugin.saveData(settings);
    this.refreshLedgerSoon();
  }

  /**
   * prefixSetting is the row of an account prefix. Unlike the other text
   * settings, a prefix is not saved on every keystroke but when the field is
   * left (or the settings are closed), as the accounts in the ledger file may
   * then be renamed to it (see changeAccountPrefix).
   */
  private prefixSetting(
    type: PrefixType,
    example: string,
    alias: string,
  ): SettingDefinition<SettingKey> {
    const { plugin } = this;
    const key = PREFIX_SETTING[type];
    return {
      name: `${type[0].toUpperCase()}${type.slice(1)} account prefix`,
      desc: prefixDesc(example, alias),
      render: (setting) => {
        let input: HTMLInputElement | undefined;
        // Set while the dialog about renaming is open.
        let changing = false;
        const commit = async (): Promise<void> => {
          if (!input || changing) {
            return;
          }
          const prefix = tidyPrefix(input.value);
          const prefixes = accountPrefixes(plugin.settings);
          if (prefix === prefixes[type]) {
            setting.setErrorMessage(null);
            input.value = plugin.settings[key];
            return;
          }
          const error = prefixError(
            type,
            prefix,
            prefixes,
            plugin.txCache?.aliases ?? new Map<string, string>(),
          );
          setting.setErrorMessage(error ?? null);
          if (error) {
            return;
          }
          changing = true;
          try {
            await plugin.changeAccountPrefix(type, prefix);
          } finally {
            changing = false;
            input.value = plugin.settings[key];
          }
        };
        const onLeave = (): void => {
          commit().catch((e) =>
            console.error('ledger: changing an account prefix failed', e),
          );
        };
        setting.addText((text) => {
          input = text.inputEl;
          text.setValue(plugin.settings[key]);
          // Fires when the field is left, or on Enter, after an edit.
          input.addEventListener('change', onLeave);
        });
        // Closing the settings removes the field without a change event.
        return onLeave;
      },
    };
  }
}

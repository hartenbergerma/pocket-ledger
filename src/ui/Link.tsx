import { linkBasename } from '../attachment-utils';
import { DeviceSource, pickDeviceFile } from '../attachments';
import { App, Menu, Platform } from 'obsidian';
import React from 'react';
import styled from 'styled-components';

/**
 * PaperclipIcon renders the paperclip glyph. Like RecurringIcon, `padding`
 * insets the glyph by widening the viewBox, so the pill can use a 19px icon box
 * (giving it the same height as the tag and recurring pills, even with no
 * label) while the glyph itself stays as small as the tag icon.
 */
export const PaperclipIcon: React.FC<{ size?: number; padding?: number }> = ({
  size = 18,
  padding = 0,
}): JSX.Element => (
  <svg
    className="ledger-link-icon"
    width={size}
    height={size}
    viewBox={`${-padding} ${-padding} ${24 + padding * 2} ${24 + padding * 2}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
  </svg>
);

// Matches the tag and recurring pills (see Tag.tsx and Recurring.tsx).
const LinkPillStyle = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  padding: 0px 7px;
  margin: 2px 3px 2px 0;
  font-size: 0.75em;
  line-height: 1.6;
  color: var(--text-muted);
  background: var(--background-secondary-alt);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  white-space: nowrap;
  vertical-align: middle;
  font-weight: normal;

  .ledger-link-icon {
    flex-shrink: 0;
    opacity: 0.75;
    margin: 0;
    fill: none;
    stroke: currentColor;
  }

  .ledger-link-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &.pending .ledger-link-label {
    font-style: italic;
  }

  &.missing {
    border-style: dashed;
    border-color: var(--text-error);
    color: var(--text-error);
  }

  &.clickable {
    cursor: pointer;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    &.clickable:not(.selected):hover {
      color: var(--text-normal);
      background: var(--background-modifier-hover);
    }
  }
  /* Brief feedback while a pill is being tapped or clicked. */
  &.clickable:not(.selected):active {
    color: var(--text-normal);
    background: var(--background-modifier-hover);
  }

  .ledger-link-remove {
    flex-shrink: 0;
    margin-left: 1px;
    padding: 0 2px;
    border-radius: var(--radius-s);
    cursor: pointer;
    opacity: 0.8;
  }

  /* Hover only where there is a real pointer: on touch screens :hover
     sticks to the last tapped element. */
  @media (hover: hover) {
    .ledger-link-remove:hover {
      opacity: 1;
      background: var(--background-modifier-hover);
    }
  }
`;

/**
 * LinkPill shows that a transaction links to a file. Without a label it is
 * just the paperclip icon (as on the transaction cards). `pending` marks a
 * file that will be saved on submit, and `missing` a link whose file no longer
 * exists.
 */
export const LinkPill: React.FC<{
  path: string;
  label?: string;
  pending?: boolean;
  missing?: boolean;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  onRemove?: () => void;
}> = ({ path, label, pending, missing, onClick, onRemove }): JSX.Element => {
  const className = [
    'ledger-link',
    onClick ? 'clickable' : '',
    pending ? 'pending' : '',
    missing ? 'missing' : '',
  ]
    .filter((c) => c)
    .join(' ');
  const title = missing
    ? `Linked file not found: ${path}`
    : pending
      ? `${path} (saved on Submit)`
      : path;
  return (
    <LinkPillStyle
      className={className}
      title={title}
      aria-label={label ? undefined : 'Open linked file'}
      onClick={onClick}
      onMouseDown={onClick ? (e) => e.preventDefault() : undefined}
    >
      <PaperclipIcon size={19} padding={8} />
      {label ? <span className="ledger-link-label">{label}</span> : null}
      {onRemove ? (
        <span
          className="ledger-link-remove"
          aria-label="Remove link"
          role="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </span>
      ) : null}
    </LinkPillStyle>
  );
};

/**
 * LinkFormValue is the link as edited in the transaction form: either an
 * existing vault path, or a file picked from the device that is saved to the
 * attachment folder when the form is submitted.
 */
export interface LinkFormValue {
  path: string;
  pendingFile?: File;
}

const LinkSelectStyle = styled.div`
  display: flex;
  align-items: center;

  .ledger-link-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 6px 10px;
  }

  .ledger-link-button .ledger-link-icon {
    fill: none;
    stroke: currentColor;
  }
`;

/**
 * LinkSelect attaches a file to the transaction being edited. It shows a
 * paperclip button, or the linked file as a removable pill. Both open a menu
 * to pick a file from the device (on mobile: files, photo library or camera)
 * or from the vault; the pill's menu can also open the linked file.
 */
export const LinkSelect: React.FC<{
  app: App;
  value: LinkFormValue;
  onChange: (value: LinkFormValue) => void;
  pickVaultFile: () => Promise<string | undefined>;
  openLink: (path: string) => void;
  linkExists: (path: string) => boolean;
}> = ({
  app,
  value,
  onChange,
  pickVaultFile,
  openLink,
  linkExists,
}): JSX.Element => {
  const fromDevice = (source: DeviceSource) => async () => {
    const file = await pickDeviceFile(source);
    if (file) {
      onChange({ path: '', pendingFile: file });
    }
  };

  const showMenu = (e: React.MouseEvent<HTMLElement>): void => {
    const menu = new Menu();
    if (value.path !== '') {
      const path = value.path;
      menu.addItem((item) =>
        item
          .setTitle('Open')
          .setIcon('external-link')
          .onClick(() => openLink(path)),
      );
      menu.addSeparator();
    }
    menu.addItem((item) =>
      item
        .setTitle(Platform.isMobile ? 'Choose file' : 'Choose file…')
        .setIcon('file')
        .onClick(fromDevice('file')),
    );
    if (Platform.isMobile) {
      menu.addItem((item) =>
        item
          .setTitle('Photo library')
          .setIcon('image')
          .onClick(fromDevice('photos')),
      );
      menu.addItem((item) =>
        item
          .setTitle('Take photo')
          .setIcon('camera')
          .onClick(fromDevice('camera')),
      );
    }
    menu.addItem((item) =>
      item
        .setTitle(
          Platform.isMobile ? 'Choose from vault' : 'Choose from vault…',
        )
        .setIcon('vault')
        .onClick(async () => {
          const path = await pickVaultFile();
          if (path) {
            onChange({ path });
          }
        }),
    );
    menu.showAtMouseEvent(e.nativeEvent);
  };

  const hasLink = value.path !== '' || !!value.pendingFile;
  return (
    <LinkSelectStyle>
      {hasLink ? (
        <LinkPill
          path={value.pendingFile ? value.pendingFile.name : value.path}
          label={
            value.pendingFile
              ? value.pendingFile.name
              : linkBasename(value.path)
          }
          pending={!!value.pendingFile}
          missing={!value.pendingFile && !linkExists(value.path)}
          onClick={showMenu}
          onRemove={() => onChange({ path: '' })}
        />
      ) : (
        <button
          type="button"
          className="ledger-link-button ledger-chip"
          onClick={showMenu}
          title="Attach a file or picture"
          aria-label="Attach a file or picture"
        >
          <PaperclipIcon size={14} />
          <span>Attach</span>
        </button>
      )}
    </LinkSelectStyle>
  );
};

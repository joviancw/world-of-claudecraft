// Pre-game wallet picker modal: lists wallet options, resolves with the pick, a
// disconnect action, or null on dismiss. Owns the shared-FocusManager instance that
// the wallet reauth and mobile launcher flows also trap focus through.

import { NATIVE_APP } from '../client_origin';
import type { WalletOption, WalletPickerMode, WalletPickerResult } from '../net/wallet';
import { FocusManager, type FocusTrapHandle } from './focus_manager';
import { t } from './i18n';
import { svgIcon } from './ui_icons';

let walletPickerModal: HTMLDivElement | null = null;
let walletPickerResolve: ((result: WalletPickerResult) => void) | null = null;
// One module-local FocusManager INSTANCE for the pre-game wallet-picker modal:
// the shared focus-trap implementation, not a second hand-rolled one. It is an instance, NOT
// a module singleton exported from focus_manager, mirroring
// how Hud owns its own FocusManager; the pre-game shell cannot reach Hud's private instance, so
// a dedicated instance is the correct unification. It owns trap + focus-first + return-to-opener
// only; this modal keeps its OWN Escape + backdrop-click close (below) because the manager
// deliberately owns no Escape and the wallet picker is not a hud.closeAll window.
export const walletFocusManager = new FocusManager();
let walletPickerFocusHandle: FocusTrapHandle | null = null;
// The control that opened the picker, captured on the FIRST open and preserved across a
// re-entrant re-open so closing the (re-)opened modal still returns focus to where the flow
// started. The re-entrant close detaches the prior modal (dropping focus to document.body), so
// re-reading document.activeElement at the new open would record body, not the real opener.
let walletPickerOpener: HTMLElement | null = null;

function closeWalletPicker(result: WalletPickerResult, returnFocus = true): void {
  const modal = walletPickerModal;
  const resolve = walletPickerResolve;
  const focusHandle = walletPickerFocusHandle;
  walletPickerModal = null;
  walletPickerResolve = null;
  walletPickerFocusHandle = null;
  if (modal) modal.remove();
  // Return focus to the opener through the shared FocusManager (replacing the manual
  // returnFocus.focus()): release(true) pops the trap and refocuses the recorded opener. The
  // re-entrant re-open path passes returnFocus=false so the FocusManager's deferred opener
  // focus cannot land AFTER (and steal focus from) the new modal's synchronous initial focus;
  // the original opener is preserved separately in walletPickerOpener for the eventual real
  // close. Drop that recorded opener only on a real (returnFocus=true) close so a re-opened
  // picker still returns to where the flow started.
  focusHandle?.release(returnFocus);
  if (returnFocus) walletPickerOpener = null;
  if (resolve) resolve(result);
}

// The wallet picker uses the shared src/ui/focus_manager FocusManager, so there
// is ONE focus-trap implementation. It keeps its own Escape + backdrop-click close because the
// manager owns no Escape and this is a pre-game shell modal, not a hud.closeAll window; the
// FocusManager is a module-local INSTANCE, never a module singleton.
export function showWalletPicker(
  wallets: readonly WalletOption[],
  selectedId: string | null,
  mode: WalletPickerMode,
): Promise<WalletPickerResult> {
  const reentrant = walletPickerResolve !== null;
  if (reentrant) closeWalletPicker(null, false);
  return new Promise<WalletPickerResult>((resolve) => {
    walletPickerResolve = resolve;
    // Capture the opener BEFORE focus moves into the modal; the FocusManager returns focus here
    // on release(). On a re-entrant re-open keep the FIRST opener (the re-entrant close already
    // detached its modal and dropped focus to body, so re-reading activeElement now would record
    // body, not the control that started the flow).
    if (!reentrant) {
      walletPickerOpener =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    const back = document.createElement('div');
    back.className = 'modal-backdrop wallet-picker-backdrop';
    back.id = 'wallet-picker-modal';

    const panel = document.createElement('div');
    panel.className = 'panel wallet-picker-modal';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'wallet-picker-title');
    panel.setAttribute(
      'aria-describedby',
      mode === 'standalone'
        ? 'wallet-picker-extension-help'
        : 'wallet-picker-help wallet-picker-extension-help',
    );

    const titleRow = document.createElement('div');
    titleRow.className = 'panel-title';
    const title = document.createElement('span');
    title.id = 'wallet-picker-title';
    title.textContent = t('wallet.connectTitle');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'x-btn wallet-picker-close';
    closeBtn.setAttribute('aria-label', t('skinEvent.close'));
    closeBtn.innerHTML = svgIcon('close');
    titleRow.append(title, closeBtn);

    const help = document.createElement('p');
    help.className = 'wallet-picker-help';
    help.id = 'wallet-picker-help';
    help.textContent = t('wallet.flowConnect');

    const extensionHelp = document.createElement('p');
    extensionHelp.className = 'wallet-picker-help wallet-picker-extension-help';
    extensionHelp.id = 'wallet-picker-extension-help';
    extensionHelp.textContent = NATIVE_APP
      ? t('wallet.seekerAppHelp')
      : mode === 'standalone'
        ? t('wallet.standaloneAppHelp')
        : mode === 'mobile'
          ? t('wallet.mobileAppHelp')
          : t('wallet.extensionHelp');

    const list = document.createElement('div');
    list.className = 'wallet-picker-list';

    if (wallets.length === 0 && mode !== 'standalone') {
      const empty = document.createElement('p');
      empty.className = 'wallet-picker-empty';
      empty.textContent = t('wallet.helpDisconnected');
      list.appendChild(empty);
    } else {
      for (const option of wallets) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wallet-picker-option';
        button.classList.toggle('selected', option.id === selectedId);
        button.setAttribute('aria-label', option.name);
        button.addEventListener('click', () => closeWalletPicker(option.id));

        const icon = document.createElement('img');
        icon.className = 'wallet-picker-icon';
        icon.src = option.icon;
        icon.alt = '';
        icon.decoding = 'async';

        const text = document.createElement('span');
        text.className = 'wallet-picker-name';
        text.textContent = option.name;

        button.append(icon, text);
        if (option.connected) {
          const badge = document.createElement('span');
          badge.className = 'wallet-picker-badge';
          badge.textContent = t('wallet.appConnected');
          button.appendChild(badge);
        }
        list.appendChild(button);
      }
    }

    panel.appendChild(titleRow);
    if (mode !== 'standalone') panel.appendChild(help);
    panel.append(extensionHelp, list);
    if (wallets.some((option) => option.connected)) {
      const disconnectBtn = document.createElement('button');
      disconnectBtn.type = 'button';
      disconnectBtn.className = 'wallet-mini wallet-picker-disconnect';
      disconnectBtn.title = t('wallet.signOutTitle');
      disconnectBtn.setAttribute('aria-label', t('wallet.signOutAria'));
      disconnectBtn.textContent = t('wallet.signOut');
      disconnectBtn.addEventListener('click', () => {
        closeWalletPicker({ action: 'disconnect' });
      });
      panel.appendChild(disconnectBtn);
    }
    back.appendChild(panel);
    document.body.appendChild(back);
    walletPickerModal = back;
    // Install the shared focus trap over the panel: Tab/Shift+Tab cycle + return-to-opener.
    // This replaces the deleted hand-rolled focusable list + inline Tab cycle, so there is one
    // focus-trap implementation (the manager re-queries the panel's focusables on each Tab).
    walletPickerFocusHandle = walletFocusManager.open({
      root: () => panel,
      returnFocusTo: walletPickerOpener,
    });

    const close = () => closeWalletPicker(null);
    closeBtn.addEventListener('click', close);
    back.addEventListener('click', (e) => {
      if (e.target === back) close();
    });
    // Keep ONLY the modal's own Escape (the FocusManager owns no Escape, and this is a
    // pre-game shell modal, not a hud.closeAll window). Tab/Shift+Tab is the shared trap's job.
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    });

    // Initial focus preserved byte-faithfully: the selected option, else the first option,
    // else the close button. Kept explicit (synchronous) so the initial-focus behavior is
    // unchanged; the shared manager owns the Tab trap + return-to-opener.
    const initialFocus =
      back.querySelector<HTMLElement>('.wallet-picker-option.selected') ??
      back.querySelector<HTMLElement>('.wallet-picker-option') ??
      closeBtn;
    initialFocus.focus();
  });
}

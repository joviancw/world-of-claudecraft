// Shared labeled fields for custom award create / edit / issue forms (site + HUD).

import { t } from './i18n';

export const RECIPIENT_MANUAL_VALUE = '__manual__';

export type RecipientPickerDoc = Document;

export interface RecipientPicker {
  root: HTMLElement;
  focus(): void;
  value(): string;
  reset(): void;
}

export interface RecipientCheckboxPicker {
  root: HTMLElement;
  focus(): void;
  selected(): string[];
  reset(): void;
}

function fieldCaption(doc: Document, text: string): HTMLDivElement {
  const lab = doc.createElement('div');
  lab.className = 'custom-award-field-label';
  lab.textContent = text;
  return lab;
}

/** Visible field title + control; associates label with inputs when possible. */
export function labeledInput(
  doc: Document,
  labelKey: Parameters<typeof t>[0],
  input: HTMLElement,
  extraClass = '',
): HTMLElement {
  const wrap = doc.createElement('div');
  wrap.className = `custom-award-field${extraClass ? ` ${extraClass}` : ''}`;
  const caption = fieldCaption(doc, t(labelKey));
  if (
    input instanceof HTMLInputElement ||
    input instanceof HTMLTextAreaElement ||
    input instanceof HTMLSelectElement
  ) {
    if (!input.id) input.id = `caf-${Math.random().toString(36).slice(2, 10)}`;
    caption.id = `${input.id}-label`;
    input.setAttribute('aria-labelledby', caption.id);
  }
  wrap.append(caption, input);
  return wrap;
}

export function labeledControl(
  doc: Document,
  labelKey: Parameters<typeof t>[0],
  control: HTMLElement,
  extraClass = '',
): HTMLElement {
  const wrap = doc.createElement('div');
  wrap.className = `custom-award-field${extraClass ? ` ${extraClass}` : ''}`;
  wrap.append(fieldCaption(doc, t(labelKey)), control);
  return wrap;
}

export function buildRecipientPicker(
  doc: RecipientPickerDoc,
  candidateNames: readonly string[],
): RecipientPicker {
  const wrap = doc.createElement('div');
  wrap.className = 'custom-award-recipient-picker';
  const select = doc.createElement('select');
  select.className = 'custom-award-field-control';
  const manual = doc.createElement('input');
  manual.type = 'text';
  manual.className = 'custom-award-field-control';
  manual.hidden = true;
  manual.setAttribute('aria-label', t('hudChrome.customAward.templatesRecipientField'));
  manual.setAttribute('placeholder', t('hudChrome.customAward.templatesRecipientPlaceholder'));

  const blank = doc.createElement('option');
  blank.value = '';
  blank.textContent = t('hudChrome.customAward.templatesRecipientPick');
  blank.disabled = true;
  blank.selected = true;
  select.append(blank);

  const seen = new Set<string>();
  for (const name of candidateNames) {
    const trimmed = name.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    const opt = doc.createElement('option');
    opt.value = trimmed;
    opt.textContent = trimmed;
    select.append(opt);
  }

  const manualOpt = doc.createElement('option');
  manualOpt.value = RECIPIENT_MANUAL_VALUE;
  manualOpt.textContent = t('hudChrome.customAward.templatesRecipientManual');
  select.append(manualOpt);

  select.addEventListener('change', () => {
    const manualMode = select.value === RECIPIENT_MANUAL_VALUE;
    manual.hidden = !manualMode;
    if (manualMode) manual.focus();
  });

  wrap.append(
    labeledInput(
      doc,
      'hudChrome.customAward.templatesRecipientField',
      select,
      'custom-award-recipient-field',
    ),
  );
  wrap.append(manual);

  return {
    root: wrap,
    focus: () => select.focus(),
    value: () => {
      if (select.value === RECIPIENT_MANUAL_VALUE) return manual.value.trim();
      return select.value.trim();
    },
    reset: () => {
      select.value = '';
      manual.value = '';
      manual.hidden = true;
    },
  };
}

/** Realm account aliases; pick one or more recipients before sending an award. */
export function buildRecipientCheckboxPicker(
  doc: RecipientPickerDoc,
  aliasLabels: readonly string[],
): RecipientCheckboxPicker {
  const wrap = doc.createElement('div');
  wrap.className = 'custom-award-recipient-picker custom-award-recipient-checklist-wrap';

  const list = doc.createElement('div');
  list.className = 'custom-award-recipient-checklist';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', t('hudChrome.customAward.templatesRecipientField'));

  const seen = new Set<string>();
  const boxes: HTMLInputElement[] = [];
  for (const label of aliasLabels) {
    const trimmed = label.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const row = doc.createElement('label');
    row.className = 'custom-award-recipient-check';
    const box = doc.createElement('input');
    box.type = 'checkbox';
    box.value = trimmed;
    box.className = 'custom-award-recipient-check-input';
    const text = doc.createElement('span');
    text.className = 'custom-award-recipient-check-label';
    text.textContent = trimmed;
    row.append(box, text);
    list.append(row);
    boxes.push(box);
  }

  wrap.append(
    labeledControl(
      doc,
      'hudChrome.customAward.templatesRecipientField',
      list,
      'custom-award-recipient-field',
    ),
  );

  return {
    root: wrap,
    focus: () => boxes[0]?.focus(),
    selected: () =>
      boxes
        .filter((b) => b.checked)
        .map((b) => b.value.trim())
        .filter(Boolean),
    reset: () => {
      for (const b of boxes) b.checked = false;
    },
  };
}

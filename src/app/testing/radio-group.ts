/**
 * Reads a one-of-N choice the way assistive technology does (MtgEngine#588): the
 * `role="radiogroup"` named `name` (by `aria-label`, or by the text of its `aria-labelledby`),
 * and its `role="radio"` options. Fails the spec, naming what it looked for, when no group has
 * that name.
 */
export function radioGroup(root: HTMLElement, name: string): HTMLElement {
  const groups = Array.from(root.querySelectorAll<HTMLElement>('[role="radiogroup"]'));
  const named = groups.find((group) => groupName(group) === name);
  if (!named) {
    const found = groups.map((group) => `"${groupName(group)}"`).join(', ') || 'none';
    throw new Error(`No radiogroup named "${name}"; radiogroups found: ${found}`);
  }
  return named;
}

function groupName(group: HTMLElement): string {
  const labelledBy = group.getAttribute('aria-labelledby');
  if (!labelledBy) return group.getAttribute('aria-label') ?? '';
  // The fixture may not be in the document yet, so look the label up from the topmost ancestor.
  let top = group;
  while (top.parentElement) top = top.parentElement;
  return top.querySelector(`#${CSS.escape(labelledBy)}`)?.textContent?.trim() ?? '';
}

export function radios(group: HTMLElement): HTMLElement[] {
  return Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
}

/**
 * Each option's state, in order: `checked` is its `aria-checked`, `tabStop` whether Tab can
 * reach it. A roving tabindex leaves exactly one option a Tab stop.
 */
export function radioStates(group: HTMLElement): { checked: string | null; tabStop: boolean }[] {
  return radios(group).map((radio) => ({
    checked: radio.getAttribute('aria-checked'),
    tabStop: radio.tabIndex === 0,
  }));
}

/** The states `radioStates` reads when option `index` of `count` is checked. */
export function checkedAt(index: number, count: number): { checked: string; tabStop: boolean }[] {
  return Array.from({ length: count }, (_, k) => ({
    checked: String(k === index),
    tabStop: k === index,
  }));
}

/** Presses `key` on the focused element, as a keyboard does: a bubbling, cancelable keydown. */
export function pressKey(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
}

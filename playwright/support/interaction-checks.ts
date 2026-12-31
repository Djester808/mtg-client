import type { Page } from '@playwright/test';
import { findCutText } from './layout-checks';
import { settle, settleLayout } from './settle';

interface ProbeOptions {
  scope: string;
  rails: string[];
  skipControls?: string;
}

// Keep DOM identities in the page. An inserted menu must not shift every later
// scroller one place, and the scroller that grows need not contain the trigger.
function probes({ scope, rails, skipControls }: ProbeOptions) {
  const root = document.querySelector(scope)!;
  const all = (host: Element, selector = '*') =>
    Array.from(host.querySelectorAll<HTMLElement>(selector));
  const name = (el: Element) => [el.localName, ...Array.from(el.classList)].join('.');
  const label = (el: HTMLElement) =>
    (el.getAttribute('aria-label') || el.innerText || el.title || el.getAttribute('alt') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50);
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 1 &&
      r.height > 1 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    );
  };
  const selector =
    'button,a[href],input,textarea,select,summary,[contenteditable=true],[tabindex]:not([tabindex="-1"]),[role=button],[role=tab],[role=switch],[role=radio],[role=checkbox],[role=menuitem],[role=combobox],[aria-expanded],[aria-pressed],[aria-haspopup],.modal-card-img';
  const tiles = [
    'app-card-tile',
    '.card-row',
    '.card-tile',
    '.collection-card',
    '.deck-card',
    '.commander-card',
    '.pl-card',
    '.post-card',
    '.cd-card-row',
    '.cd-deck-card',
    '.suggest-card',
    '.card-wrap',
  ];
  const seen = new Map<string, Set<Element>>();
  const controls = all(root, selector).filter((el) => {
    if (skipControls && el.closest(skipControls)) return false;
    if (el.closest(':disabled,[aria-disabled=true],[inert],.sr-only') || !visible(el)) return false;
    for (const kind of tiles) {
      const tile = el.closest(kind);
      if (!tile) continue;
      const group = seen.get(kind) ?? new Set<Element>();
      seen.set(kind, group.add(tile));
      return group.size <= 2;
    }
    return true;
  });
  const paint = (control: HTMLElement) => {
    const parts: string[][] = [];
    for (const el of [control, ...all(control)]) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      for (const pseudo of [null, '::before', '::after']) {
        const s = getComputedStyle(el, pseudo);
        if (
          pseudo &&
          (s.content === 'none' ||
            s.content === 'normal' ||
            s.display === 'none' ||
            s.opacity === '0' ||
            s.visibility !== 'visible')
        )
          continue;
        parts.push([
          s.content,
          s.color,
          s.backgroundColor,
          s.backgroundImage,
          s.borderTop,
          s.borderRight,
          s.borderBottom,
          s.borderLeft,
          s.boxShadow,
          s.opacity,
          s.outline,
          s.fontWeight,
          s.transform,
        ]);
      }
    }
    return JSON.stringify(parts);
  };
  const scroll = (el: Element) => {
    const s = getComputedStyle(el);
    const doc = el === document.documentElement;
    if (!doc && !/auto|scroll/.test(s.overflow)) return;
    const w = el.scrollWidth,
      h = el.scrollHeight;
    const bar = (overflow: string, extra: boolean) =>
      overflow === 'scroll' || (extra && (overflow === 'auto' || doc));
    const bars =
      (bar(s.overflowX, w > el.clientWidth) ? 'x' : '') +
      (bar(s.overflowY, h > el.clientHeight) ? 'y' : '');
    return { w, h, bars, description: `${w}x${h} (${bars || '-'})` };
  };
  const snapshot = () => {
    const boxes = new Map<Element, NonNullable<ReturnType<typeof scroll>>>();
    const shown = new Set<Element>();
    for (const el of [document.documentElement, ...all(document.documentElement)]) {
      if (!visible(el)) continue;
      shown.add(el);
      const size = scroll(el);
      if (size) boxes.set(el, size);
    }
    return { boxes, shown };
  };
  // Check the new surface itself as well as its text. A fixed lens can live
  // outside its dialog, and a popover in the top layer escapes ancestor clips.
  const offScreen = (r: DOMRect, checkHeight: boolean) =>
    r.left < -1 ||
    r.right > innerWidth + 1 ||
    (checkHeight && (r.top < -1 || r.bottom > innerHeight + 1));
  const clipped = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const topLayer = ':popover-open,:modal';
    let fixed = getComputedStyle(el).position === 'fixed';
    let scrollableY = false;
    if (!el.matches(topLayer)) {
      for (let a = el.parentElement; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        // `display: contents` draws no box: its rect is empty and it clips nothing.
        if (s.display === 'contents') continue;
        if (fixed && s.transform === 'none' && s.filter === 'none') continue;
        const b = a.getBoundingClientRect();
        if (/auto|scroll/.test(s.overflowY)) scrollableY = true;
        if (
          (/hidden|clip/.test(s.overflowX) && (r.left < b.left - 1 || r.right > b.right + 1)) ||
          (!scrollableY &&
            /hidden|clip/.test(s.overflowY) &&
            (r.top < b.top - 1 || r.bottom > b.bottom + 1))
        )
          return name(a);
        fixed = s.position === 'fixed';
        if (a.matches(topLayer)) break;
      }
    }
    const floating =
      fixed ||
      el.matches(topLayer + ', [role=menu], [role=listbox], [role=dialog], [role=tooltip]');
    return offScreen(r, !scrollableY && floating) ? 'viewport' : '';
  };
  let before: ReturnType<typeof snapshot>;
  let button: HTMLElement, key: string, attribute: string, initial: string | null, style: string;
  let hovered: string;
  const state = () => button.getAttribute(attribute);
  const popups = '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],:popover-open,:modal';
  const blur = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  // Only these inline panels can legitimately extend their own scrolling host.
  const inlineDisclosures = [
    { trigger: 'button.insights-btn', host: '.detail-shell' },
    { trigger: 'button.fx-toggle', host: 'app-card-search-panel.is-open' },
  ];
  // A drawer lies over the board, and the board gains that much sideways room, so every card can
  // be panned out from under it (MtgEngine#1158). Only the board, only behind an open drawer, and
  // no further than the drawer is wide.
  const drawerRoom = (el: Element, width: number) => {
    const body = el.parentElement;
    if (!body?.matches('.detail-body') || !el.matches('.grid-area, .groups-area')) return false;
    const widest = Math.max(
      0,
      ...Array.from(body.children)
        .filter((c) => c !== el && getComputedStyle(c).position === 'absolute' && visible(c))
        .map((c) => c.getBoundingClientRect().width),
    );
    return widest > 0 && width - el.clientWidth <= widest + 1;
  };
  const checkScroll = (after: ReturnType<typeof snapshot>, phase: string, scrollbar: string[]) => {
    for (const [el, now] of after.boxes) {
      const was = before.boxes.get(el);
      if (!was && rails.some((sel) => el.matches(sel))) continue;
      // A side panel takes space from a fluid board. The narrower board
      // still fits exactly and neither side has horizontal overflow.
      const reflow =
        was &&
        phase === 'open' &&
        now.w < was.w &&
        !was.bars.includes('x') &&
        !now.bars.includes('x');
      const inlineGrowth =
        phase === 'open' &&
        inlineDisclosures.some(
          ({ trigger, host }) => button.matches(trigger) && button.closest(host) === el,
        );
      const room = !!was && now.w > was.w && drawerRoom(el, now.w);
      const changed = was
        ? (!reflow && !room && was.w !== now.w) ||
          (phase !== 'open' && was.h !== now.h) ||
          Array.from(now.bars).some(
            (bar) =>
              !was.bars.includes(bar) && !(inlineGrowth && bar === 'y') && !(room && bar === 'x'),
          )
        : now.bars.includes('x') || (phase !== 'open' && !!now.bars);
      if (changed)
        scrollbar.push(
          `${key} ${phase} ${name(el)}\t${was?.description ?? 'new'} -> ${now.description}`,
        );
    }
  };
  const checkSurfaces = (after: ReturnType<typeof snapshot>, phase: string, cut: string[]) => {
    let opened = false;
    for (const el of after.shown) {
      if (before.shown.has(el) || !(el instanceof HTMLElement) || el.closest('.sr-only')) continue;
      opened = true;
      if (
        !before.shown.has(el.parentElement!) &&
        !el.matches(popups + ',.img-magnifier-lens,button,a[href],[role=menuitem]')
      )
        continue;
      const by = clipped(el);
      if (by) {
        const r = el.getBoundingClientRect();
        cut.push(
          `${key} ${phase} ${name(el)} "${label(el)}" cut by ${by}\t${[r.left, r.top, r.right, r.bottom].map(Math.round).join(',')}`,
        );
      }
    }
    return opened;
  };
  return {
    missing: ['.modal-card-img', '.insights-btn'].find(
      (sel) => root.querySelector(sel) && !controls.some((el) => el.matches(sel)),
    ),
    keys: controls.map((el) => `${name(el)} "${label(el)}"`),
    prepare(i: number) {
      blur();
      button = controls[i];
      if (!button?.isConnected || !visible(button)) return false;
      const r = button.getBoundingClientRect();
      if (!button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
        button.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      return true;
    },
    begin(i: number) {
      key = this.keys[i];
      attribute =
        ['aria-expanded', 'aria-pressed', 'aria-haspopup'].find((a) => button.hasAttribute(a)) ??
        '';
      initial = state();
      const danger = /\b(delete|remove|sign out|log out|revoke|discard|destroy|unsubscribe)\b/i;
      // The binder search opens its list on typing, so a click on the field changes nothing.
      const toggle =
        !!attribute &&
        !button.matches('app-binder-search input') &&
        !(attribute === 'aria-haspopup' && initial === 'false') &&
        !button.closest('a[href],[role=link],.danger,[type=submit],[type=reset]') &&
        !(button instanceof HTMLButtonElement && button.form && button.type === 'submit') &&
        !danger.test([button.innerText, button.getAttribute('aria-label'), button.title].join(' '));
      style = toggle ? paint(button) : '';
      hovered = '';
      before = snapshot();
      const r = button.getBoundingClientRect();
      const lens = button.matches('.modal-card-img');
      const x = lens ? r.right - 8 : r.left + r.width / 2;
      const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
      // A sticky header may cover the centre of a partly visible row.
      const point = [
        [x, y],
        [x, r.bottom - 4],
        [x, r.top + 4],
        [r.left + 4, y],
        [r.right - 4, y],
      ].find(([cx, cy]) => button.contains(document.elementFromPoint(cx, cy))) ?? [x, y];
      return {
        x: point[0],
        y: point[1],
        local: scope !== 'body' || !!button.closest('main'),
        toggle,
        lens,
        privacy: button.id === 'deck-privacy',
        insights: button.matches('.insights-btn'),
      };
    },
    focus() {
      button.focus({ preventScroll: true });
    },
    blur,
    activate() {
      button.click();
    },
    inspect(phase: string) {
      const after = snapshot();
      const scrollbar: string[] = [],
        cut: string[] = [],
        samestate: string[] = [];
      checkScroll(after, phase, scrollbar);
      const opened = checkSurfaces(after, phase, cut);
      // A dialog launcher has no on/off state. Inspect its dialog above.
      if (phase === 'hover' && button.matches('.insights-btn')) hovered = paint(button);
      if (phase !== 'open' || attribute === 'aria-haspopup')
        return { scrollbar, cut, samestate, opened };
      // Build swaps the View sheet for a workspace with a new instance
      // of the same toggle. Compare against the one the reader sees there.
      if (button.matches('.build-toggle') && (!button.isConnected || !visible(button)))
        button = all(document.body, '.build-toggle').find(visible) ?? button;
      // Deck Build takes over the screen and is closed from inside itself, so its
      // toggle has no open look to compare (MtgEngine#853).
      const deckBuild =
        button.matches('.build-toggle') && !!document.querySelector('app-deck-build');
      if (deckBuild && !visible(button)) return { scrollbar, cut, samestate, opened };
      if (!button.isConnected || !visible(button)) {
        samestate.push(`${key}\ttrigger disappeared before comparing paint`);
      } else {
        const change = `${attribute} ${initial} -> ${state()}`;
        if (initial === state()) samestate.push(`${key}\t${change}, did not toggle`);
        else if (style === paint(button)) samestate.push(`${key}\t${change}, identical paint`);
        else if (hovered === paint(button))
          samestate.push(`${key}\t${change}, open looks identical to closed hover`);
      }
      return { scrollbar, cut, samestate, opened };
    },
    restore() {
      if (
        !button.isConnected ||
        !visible(button) ||
        attribute === 'aria-haspopup' ||
        button.matches('input')
      )
        return false;
      if (initial !== state()) button.click();
      return true;
    },
    restored() {
      return (
        visible(root) &&
        button.isConnected &&
        visible(button) &&
        initial === state() &&
        !all(document.body, popups).some((el) => visible(el) && !before.shown.has(el))
      );
    },
  };
}

/**
 * Exercise the controls present on arrival. Reopen a replaced workspace before continuing.
 * skipControls omits triggers only. bodyCuts reuses a settled whole-body scan with the same rails.
 * minControls counts completed probes in the scope, inside main only for whole-page scans.
 */
export async function findInteractions(
  page: Page,
  scope: string,
  reopen?: () => Promise<void>,
  rails: string[] = [],
  {
    skipControls,
    bodyCuts,
    minControls,
  }: { skipControls?: string; bodyCuts?: string[]; minControls?: number } = {},
) {
  const result = { scrollbar: [] as string[], samestate: [] as string[], cut: [] as string[] };
  const url = page.url();
  const away = () => page.mouse.move(-1, -1);
  const options = { scope, rails, skipControls };
  // A visible box can still be transparent or inert. Let render callbacks run,
  // settle any motion they start and require the same ordered controls twice.
  const discover = async () => {
    await away();
    let previous: string[] | undefined;
    let missing: string | undefined;
    for (let round = 0; round < 20; round++) {
      await settleLayout(page);
      await settle(page);
      const candidate = await page.evaluateHandle(probes, options);
      const snapshot = await candidate.evaluate((p) => ({ keys: p.keys, missing: p.missing }));
      missing = snapshot.missing;
      const current = snapshot.keys;
      if (
        !missing &&
        previous?.length === current.length &&
        current.every((k, i) => k === previous?.[i])
      )
        return candidate;
      previous = current;
      await candidate.dispose();
    }
    if (missing) throw new Error('Missing interaction target ' + missing);
    throw new Error('Interaction controls did not settle in ' + scope);
  };
  let probe = await discover();
  const keys = await probe.evaluate((p) => p.keys);
  const baseline = bodyCuts ?? (await findCutText(page, 'body', rails));
  const existing = new Set(baseline.map((f) => f.split('\t')[0]));
  const reset = async () => {
    await probe.dispose();
    if (reopen) await reopen();
    else await page.reload();
    probe = await discover();
  };
  let exercised = 0;
  for (const [i, key] of keys.entries()) {
    const prepare = () =>
      probe.evaluate((p, { index, key }) => p.keys[index] === key && p.prepare(index), {
        index: i,
        key,
      });
    if (!(await prepare())) {
      await reset();
      if (!(await prepare())) throw new Error('Could not restore ' + key);
    }
    await settle(page);
    const { x, y, local, toggle, lens, privacy, insights } = await probe.evaluate(
      (p, index) => p.begin(index),
      i,
    );
    const inspect = async (phase: string) => {
      await settle(page);
      const found = await probe.evaluate((p, state) => p.inspect(state), phase);
      result.scrollbar.push(...found.scrollbar);
      result.samestate.push(...found.samestate);
      result.cut.push(...found.cut);
      if (found.opened || phase === 'open') {
        for (const f of await findCutText(page, 'body', rails)) {
          if (!existing.has(f.split('\t')[0])) result.cut.push(key + ' ' + phase + ' ' + f);
        }
      }
    };
    await page.mouse.move(x, y);
    if (lens) await page.locator('.img-magnifier-lens').waitFor({ state: 'visible' });
    await inspect('hover');
    await away();
    await probe.evaluate((p) => p.focus());
    await inspect('focus');
    await probe.evaluate((p) => p.blur());
    if (local) exercised++;
    if (!toggle) continue;
    await settle(page);
    try {
      await probe.evaluate((p) => p.activate());
      if (page.url() === url) {
        // The server's reply, not the click, sets the pressed state here.
        if (privacy) await page.locator('#deck-privacy:enabled').waitFor();
        if (insights) await page.locator('.collection-insights').waitFor();
        await probe.evaluate((p) => p.blur());
        await inspect('open');
        if (!(await probe.evaluate((p) => p.restore()))) await page.keyboard.press('Escape');
        if (privacy) await page.locator('#deck-privacy:enabled').waitFor();
        await settle(page);
        if (await probe.evaluate((p) => p.restored())) continue;
      }
    } catch (error) {
      if (page.url() === url) throw error;
    }
    await reset();
  }
  await probe.dispose();
  if (minControls !== undefined && exercised < minControls)
    throw new Error(`Exercised ${exercised} controls, expected at least ${minControls}`);
  return result;
}

import type { Locator, Page, JSHandle } from '@playwright/test';
import { settleLayout } from './settle';

/** Only movement in Y by the exact space reserved in flow. Never exempt a resize. */
export const allowedMovements = {
  offline:
    'The shell reserves the status line height below navigation to keep the header readable.',
  insights:
    'Binder charts sit between the header and the tools, pushing the grid down with the tools.',
} as const;

type Target = string | Locator | JSHandle<() => void>;
export type PanelAction = {
  press: Target;
  input?: 'touch' | 'Escape';
} & ({ visible: string; gone?: string } | { gone: string; visible?: string });

type Box = { x: number; y: number; width: number; height: number };
const describeBox = (box: Box) => `(${box.x}, ${box.y}) ${box.width} x ${box.height} px`;

/** Native CSS selectors for the end state. A Locator can identify the control by accessible name.
 * A page function handle lets a non-click event (such as going offline) start in the same task.
 * Keep the original nodes even under an opaque sheet, and compare to the pre-press frame
 * throughout. Comparing adjacent frames alone misses slow drift.
 */
export async function holdsStill(
  page: Page,
  action: PanelAction,
  elements?: Record<string, string>,
  options: { timeout?: number; movement?: keyof typeof allowedMovements } = {},
) {
  await settleLayout(page);
  const { press, visible, gone, input } = action;
  const target = typeof press === 'string' ? page.locator(press) : press;
  const trigger =
    'elementHandle' in target ? await target.elementHandle({ timeout: 3000 }) : target;
  const failures = await page.evaluate(
    async ({ trigger, visible, gone, input, elements, timeout, movement }) => {
      function drawn(el: Element) {
        const r = el.getBoundingClientRect();
        return (
          el.isConnected &&
          r.width > 0 &&
          r.height > 0 &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        );
      }
      function shown(selector: string) {
        return Array.from(document.querySelectorAll(selector)).some((el) => {
          const r = el.getBoundingClientRect();
          return (
            drawn(el) && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
          );
        });
      }
      const watched = new Map<Element, string>();
      function watch(name: string, selector: string) {
        const el = document.querySelector(selector);
        if (!el || !drawn(el)) throw new Error(name + ' missing before press: ' + selector);
        watched.set(el, name);
      }
      async function watchPage() {
        // Leaving the deck panel for another one, the panel itself is the thing that goes.
        const leaves = !!gone?.startsWith('.side-panel') && !visible?.match(/^\.(side|mana)-panel/);
        if (document.querySelector('.side-panel.is-open') && visible && !leaves)
          watch('drawer', '.side-panel');
        const build = document.querySelector('app-deck-build .workspace');
        const binderBuild = document.querySelector('app-card-side-list');
        watch('page header', build ? '.build-head' : '.detail-header');
        watch(
          'tool row',
          build ? '.workspace .tools' : binderBuild ? '.search-input-row' : '.cgf-row',
        );
        const heading = build
          ? '.workspace .side-list-header'
          : binderBuild
            ? '.side-list-header'
            : '.groups-list .group-header, .col-group-header';
        if (
          document.querySelector(heading) ||
          (document.querySelector('.groups-list .visual-card') && !build)
        )
          watch('first column heading', heading);
        if (!build && !binderBuild) {
          watch('Filters button', '.filters-trigger');
          watch('View button', '.view-trigger');
          watch('Insights button', '.detail-header .insights-btn, .deck-insights-btn');
        }
        const selector = build
          ? '.workspace app-deck-build-row'
          : binderBuild
            ? '.side-list-row'
            : '.groups-list :is(.visual-card, .card-row, .free-card), .card-grid .card-tile';
        await watchCards(selector);
        if (visible?.startsWith('.side-panel') || gone?.startsWith('.side-panel')) watchDeck();
      }
      // Check the full board, including columns covered by the open drawer.
      function watchDeck() {
        watch('Rules button', '.deck-status-btn');
        watch('Commander button', '.tool-btn--cmdr');
        watch('More button', '.deck-more-btn');
        for (const el of Array.from(
          document.querySelectorAll(
            '.groups-list :is(.group-header, .visual-card, .card-row, .free-card)',
          ),
        )) {
          if (!watched.has(el) && drawn(el))
            watched.set(
              el,
              el.querySelector('.card-open')?.getAttribute('aria-label') ?? el.textContent!.trim(),
            );
        }
      }
      async function watchCards(selector: string) {
        // IntersectionObserver includes overflow clipping, but ignores an overlay covering the board.
        const cards = Array.from(document.querySelectorAll(selector)).filter(drawn);
        if (!cards.length) throw new Error('No cards to watch: ' + selector);
        let list = await new Promise<Element[]>((resolve) => {
          const observer = new IntersectionObserver((entries) => {
            observer.disconnect();
            resolve(entries.filter((e) => e.intersectionRatio > 0).map((e) => e.target));
          });
          cards.forEach((el) => observer.observe(el));
        });
        // Charts can push the entire grid below the fold. Track the cards coming back on close.
        if (!list.length && movement === 'insights' && gone === 'app-collection-insights')
          list = cards;
        if (!list.length) throw new Error('No visible cards before press: ' + selector);
        for (const [index, position] of [
          [0, 'first'],
          [list.length - 1, 'last'],
          [Math.floor(list.length / 2), 'middle'],
        ] as const) {
          const el = list[index];
          if (watched.has(el)) continue;
          const name =
            el.querySelector('.row-name')?.textContent?.trim() ??
            el.querySelector('.card-open')?.getAttribute('aria-label');
          if (!name) throw new Error('Missing name for ' + position + ' card');
          watched.set(el, position + ' card, ' + name);
        }
      }
      if (elements) {
        for (const [name, selector] of Object.entries(elements)) watch(name, selector);
      } else await watchPage();
      if (!visible && !gone) throw new Error('Name a panel to open or close');
      if (!watched.size) throw new Error('No elements to watch');
      if (visible && shown(visible)) throw new Error('Already visible before press: ' + visible);
      if (gone && !shown(gone)) throw new Error('Already gone before press: ' + gone);
      function read(el: Element) {
        if (!drawn(el)) return null;
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      }
      function inset() {
        if (movement === 'offline')
          return (
            parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--status-h')) ||
            0
          );
        if (movement === 'insights')
          return (
            document.querySelector('app-collection-insights')?.getBoundingClientRect().height ?? 0
          );
        return 0;
      }
      const initial = inset();
      const baseline = Array.from(watched, ([el, name]) => {
        const box = read(el);
        if (!box) throw new Error(name + ' missing before press');
        const fixed = movement === 'insights' && !!el.closest('.detail-header');
        return { el, name, box, fixed };
      });
      const start = performance.now();
      const frames: { ms: number; shift: number; boxes: (Box | null)[] }[] = [];
      function activate() {
        if (typeof trigger === 'function') trigger();
        else {
          if (!drawn(trigger) || trigger.matches(':disabled'))
            throw new Error('Press target hidden or disabled');
          if (input === 'Escape')
            trigger.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
            );
          else if (input === 'touch')
            trigger.dispatchEvent(
              new PointerEvent('click', { pointerType: 'touch', bubbles: true }),
            );
          else (trigger as HTMLElement).click();
        }
      }
      activate();
      // Two more identical frames after the first idle frame. Ignore endless spinners
      // just as settleLayout does. A delayed switch must reach its new panel first.
      async function sample() {
        let equal = 0;
        let previous = '';
        while (equal < 2) {
          await new Promise(requestAnimationFrame);
          const ms = Math.round(performance.now() - start);
          const boxes = baseline.map(({ el }) => read(el));
          frames.push({ ms, boxes, shift: inset() - initial });
          const busy = document
            .getAnimations()
            .some(
              (a) =>
                (a.pending || a.playState === 'running') &&
                a.effect?.getComputedTiming().endTime !== Infinity,
            );
          const ready = (!visible || shown(visible)) && (!gone || !shown(gone));
          const current = JSON.stringify(boxes);
          equal = !busy && ready && current === previous ? equal + 1 : 0;
          previous = busy || !ready ? '' : current;
          if (ms > timeout)
            throw new Error(
              'Did not settle in ' +
                timeout +
                ' ms, expected ' +
                (visible ? 'visible ' + visible : '') +
                (gone ? ' gone ' + gone : '') +
                (busy ? ' (animation running)' : ''),
            );
        }
      }
      await sample();
      return baseline.flatMap(({ name, box, fixed }, i) => {
        const frame = frames.find((f) => {
          const next = f.boxes[i];
          const dy = fixed ? 0 : f.shift;
          return (
            !next ||
            Math.abs(next.y - box.y - dy) > 1 ||
            (['x', 'width', 'height'] as const).some((key) => Math.abs(next[key] - box[key]) > 1)
          );
        });
        return frame ? [{ name, ms: frame.ms, before: box, after: frame.boxes[i] }] : [];
      });
    },
    {
      trigger,
      visible,
      gone,
      input,
      elements,
      movement: options.movement,
      timeout: options.timeout ?? 5000,
    },
  );
  if (failures.length)
    throw new Error(
      failures
        .map(
          ({ name, ms, before, after }) =>
            `${name} at ${ms} ms: ${describeBox(before)} -> ${after ? describeBox(after) : 'vanished (no box)'}`,
        )
        .join('\n'),
    );
}

import { mountStyled, StyledFrame, styledFrame } from '../testing/styled-frame';
import { BackgroundPickerComponent } from '../tools/life-counter/background-picker/background-picker.component';
import { ExploreComponent } from '../explore/explore.component';
import { CollectionUndoComponent } from '../components/collection-undo/collection-undo.component';
import { CollectionBulkToolsComponent } from '../components/collection-bulk-tools/collection-bulk-tools.component';
import { ToastContainerComponent } from '../components/toast/toast-container.component';
import { ProfileEditComponent } from '../profile/profile-edit/profile-edit.component';
import { DeckSuggestionsPanelComponent } from '../components/deck-suggestions-panel/deck-suggestions-panel.component';
import { CollectionListComponent } from '../collection/collection-list/collection-list.component';
import { DeckListComponent } from '../deck/deck-list/deck-list.component';

/**
 * Every position: fixed element whose rules reach a screen edge, laid out on an iPhone 15 Pro
 * in both orientations with the component's real stylesheet. A desktop browser has no notch:
 * the --safe-* tokens stand in for env(safe-area-inset-*), which is all they read on a phone.
 * The overlays with component specs of their own (seat sheet, keyword sheet, card modal,
 * scanner, dialogs, cover picker, tile sheet, navbar, phone sheets) are asserted there.
 */
interface Phone {
  name: string;
  w: number;
  h: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}
const PORTRAIT: Phone = {
  name: 'portrait',
  w: 393,
  h: 852,
  top: 59,
  right: 0,
  bottom: 34,
  left: 0,
};
const LANDSCAPE: Phone = {
  name: 'landscape',
  w: 852,
  h: 393,
  top: 0,
  right: 59,
  bottom: 21,
  left: 59,
};

/** Content far taller than either screen, so a height cap decides where a panel sits. */
const TALL = '<div style="height: 3000px"></div>';

interface Case {
  name: string;
  host: string;
  html: string;
  component?: unknown;
  /** The element that has to stay inside the safe area, and how far in from each edge. */
  inside: string;
  gap?: number;
  /** Edges the element reaches; the others are free (the bar clears the top, for one). */
  edges?: ('top' | 'right' | 'bottom' | 'left')[];
}

const CASES: Case[] = [
  {
    name: 'life counter backdrop picker',
    host: 'app-background-picker',
    component: BackgroundPickerComponent,
    html: `<div class="picker-scrim"></div><section class="picker"><header class="picker-header">
      <h2 class="picker-title">Backdrop</h2><button class="picker-close">x</button></header>
      <div class="picker-body">${TALL}</div></section>`,
    inside: '.picker-close, .picker-body',
  },
  {
    name: 'explore dialog',
    host: 'app-explore',
    component: ExploreComponent,
    html: `<div class="explore-dialog-backdrop"><div class="explore-dialog">${TALL}</div></div>`,
    inside: '.explore-dialog',
    gap: 16,
  },
  {
    name: 'publish to forum modal',
    host: 'app-deck-detail',
    html: `<div class="publish-modal-backdrop"><div class="publish-modal">${TALL}</div></div>`,
    inside: '.publish-modal',
    gap: 16,
  },
  {
    name: 'collection undo banner',
    host: 'app-collection-undo',
    component: CollectionUndoComponent,
    html: '<div class="collection-undo-banner">Moved 3 cards <button>Undo</button></div>',
    inside: '.collection-undo-banner',
    gap: 16,
    edges: ['right', 'bottom'],
  },
  // Bulk edit's Undo is the collection undo banner above (MtgEngine#441); its dialog is the
  // shared dialog frame, with the actions pinned below a scrolling body.
  {
    name: 'bulk edit dialog',
    host: 'app-collection-bulk-tools',
    component: CollectionBulkToolsComponent,
    html: `<div class="bulk-overlay"><section class="bulk-panel"><header class="bulk-header">
      <h2>Edit</h2></header><form class="bulk-form"><div class="bulk-body">${TALL}</div>
      <div class="bulk-actions"><footer class="bulk-pair"><button class="bulk-cancel">Cancel</button>
      <button class="bulk-apply">Add tag</button></footer><div class="bulk-strip">
      <button class="bulk-remove">Remove 1 card</button></div></div></form></section></div>`,
    inside: '.bulk-cancel',
    gap: 16,
    edges: ['right', 'bottom', 'left'],
  },
  {
    name: 'toast stack',
    host: 'app-toast-container',
    component: ToastContainerComponent,
    html: '<div class="toast-layer"><div class="toast-stack" style="width: 200px; height: 40px"></div></div>',
    inside: '.toast-stack',
    gap: 16,
    edges: ['right', 'bottom'],
  },
  {
    name: 'profile save bar',
    host: 'app-profile-edit',
    component: ProfileEditComponent,
    html: `<div class="pe-savebar"><span class="pe-savebar-text">Unsaved changes</span>
      <div class="pe-savebar-actions"><button>Save</button></div></div>`,
    inside: '.pe-savebar-text, .pe-savebar-actions',
    edges: ['right', 'bottom', 'left'],
  },
  {
    name: 'suggestion pool modal',
    host: 'app-deck-suggestions-panel',
    component: DeckSuggestionsPanelComponent,
    html: `<div class="sugg-more-backdrop"><div class="sugg-more-modal">${TALL}</div></div>`,
    inside: '.sugg-more-modal',
    gap: 24,
  },
  {
    name: 'new collection modal',
    host: 'app-collection-list',
    component: CollectionListComponent,
    html: `<div class="modal-overlay"><div class="modal">${TALL}</div></div>`,
    inside: '.modal',
  },
  {
    name: 'new deck modal',
    host: 'app-deck-list',
    component: DeckListComponent,
    html: `<div class="modal-overlay"><div class="modal">${TALL}</div></div>`,
    inside: '.modal',
  },
  {
    name: 'card search sheet below the rail breakpoint',
    host: 'div',
    html: `<app-card-search-panel class="is-open"><div class="row">${TALL}</div></app-card-search-panel>`,
    inside: '.row',
    edges: ['right', 'left'],
  },
];

describe('Safe-area audit: fixed elements that reach a screen edge', () => {
  const frames: StyledFrame[] = [];
  afterEach(() => frames.splice(0).forEach((f) => f.frame.remove()));

  for (const phone of [PORTRAIT, LANDSCAPE]) {
    for (const c of CASES) {
      it(`keeps the ${c.name} inside the safe area in ${phone.name}`, async () => {
        const f = await styledFrame(phone.w, phone.h);
        frames.push(f);
        const root = f.doc.documentElement.style;
        root.setProperty('--safe-top', `${phone.top}px`);
        root.setProperty('--safe-right', `${phone.right}px`);
        root.setProperty('--safe-bottom', `${phone.bottom}px`);
        root.setProperty('--safe-left', `${phone.left}px`);
        const host = mountStyled(f, c.host, c.html, c.component);
        host.querySelectorAll<HTMLElement>('*').forEach((el) => {
          el.style.animation = 'none';
          // A sheet's last row is judged where the reader sees it: scrolled to the end.
          el.scrollTop = el.scrollHeight;
        });

        const edges = c.edges ?? ['top', 'right', 'bottom', 'left'];
        const gap = c.gap ?? 0;
        const els = host.querySelectorAll<HTMLElement>(c.inside);
        expect(els.length).withContext('rendered').toBeGreaterThan(0);
        els.forEach((el) => {
          const box = el.getBoundingClientRect();
          // Hidden or collapsed means the rule did not lay it out at all.
          expect(box.height).withContext(`${c.inside} has a box`).toBeGreaterThan(0);
          if (edges.includes('top')) {
            expect(box.top)
              .withContext('top')
              .toBeGreaterThanOrEqual(phone.top + gap);
          }
          if (edges.includes('right')) {
            expect(box.right)
              .withContext('right')
              .toBeLessThanOrEqual(phone.w - phone.right - gap);
          }
          if (edges.includes('bottom')) {
            expect(box.bottom)
              .withContext('bottom')
              .toBeLessThanOrEqual(phone.h - phone.bottom - gap);
          }
          if (edges.includes('left')) {
            expect(box.left)
              .withContext('left')
              .toBeGreaterThanOrEqual(phone.left + gap);
          }
        });
      });
    }
  }
});

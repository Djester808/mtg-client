import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { CardGridFiltersComponent } from './card-grid-filters.component';
import { CollectionViewComponent } from '../collection-view/collection-view.component';
import { CardFilters } from '../../models/card-filters';
import { CollectionApiService } from '../../services/collection-api.service';
import { PHONE_QUERY } from '../../shared/breakpoints.service';

/**
 * Geometry, measured in the browser Karma already runs.
 *
 * The sibling spec verifies the bar's behaviour without a TestBed and says the layout is
 * verified in the browser. This is the layout half, and it is here because eyeballing it
 * missed the bug twice: `.cgf-clusters .cgf-left` sets `flex-wrap: wrap` for the dropdown
 * panel, and `display: contents` removes the panel's *box* but not its DOM ancestry, so
 * that rule kept applying to the laid-out bar. The deck's left cluster wrapped onto a
 * second line and every other column sat a line below it. Nothing in 831 behavioural specs
 * could see that, and it only shows on the page with enough projected controls to overflow
 * one line — which is why it looked like the two grids were "behaving differently".
 *
 * `angular.json` puts `src/styles/global.scss` in the Karma harness, so these render
 * against the real cascade, `.cgf-group`/`.cgf-label` included.
 */
@Component({
  standalone: true,
  imports: [CommonModule, CardGridFiltersComponent, CollectionViewComponent],
  providers: [{ provide: CollectionApiService, useValue: {} }],
  template: `
    <div [style.width.px]="width" [style.--text-scale]="textScale">
      <app-card-grid-filters
        [filters]="filters"
        [showQuery]="showQuery"
        [serverSearch]="!!queryError"
        [serverQueryError]="queryError"
        [facets]="true"
        [sortControls]="sortControls"
        [ownableTypes]="ownableTypes"
        [setOptions]="setOptions"
        zoomLabel="100%"
      >
        <ng-container cgfView>
          <app-collection-view
            *ngIf="ownableTypes"
            layout="visual"
            group="none"
            sort="name"
            direction="asc"
            density="half"
            [text]="false"
            [zoom]="1"
            [merged]="false"
          ></app-collection-view>
          <button style="grid-area:select;width:74px;height:44px" *ngIf="ownableTypes">
            Select
          </button>
        </ng-container>
        <ng-container cgfLeft>
          <!-- Side by side, as both pages now project them: Group By then Layout. Stacking
               made the cluster taller than the bar's first grid row and the facet band
               below painted over the Layout buttons, swallowing every click on them. -->
          <div class="cgf-group" *ngFor="let g of leftGroups">
            <span class="cgf-label">{{ g.label }}</span>
            <div class="probe-control" [style.height.px]="g.h" [style.width.px]="g.w"></div>
          </div>
        </ng-container>
        <div class="cgf-group" cgfRight>
          <span class="cgf-label">Display</span>
          <div class="probe-control" style="height: 30px" [style.width.px]="rightW"></div>
        </div>
      </app-card-grid-filters>
    </div>
  `,
})
class HostComponent {
  filters = new CardFilters();
  showQuery = true;
  queryError = '';
  setOptions = [{ value: '__all', label: 'All Sets' }];
  sortControls = false;
  ownableTypes = false;
  rightW = 200;
  textScale = 1;
  width = 1400;
  /**
   * Group By and Layout at the widths the deck's real controls measure in the running app
   * (probed at 1366px: the two columns span x=24→128 and x=142→290). With the bar's own
   * Set and Filters columns beside them that is the widest cluster either page builds, so
   * it is the one that decides whether a column can hold its contents.
   */
  leftGroups = [
    { label: 'Group By', h: 38, w: 104 },
    { label: 'Layout', h: 34, w: 148 },
  ];
}

/** Renders at `width` and returns the bar's measured geometry. */
function layoutAt(width: number) {
  const fixture = TestBed.createComponent(HostComponent);
  fixture.componentInstance.width = width;
  // Container queries and getBoundingClientRect need the fixture in the document.
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();

  const root: HTMLElement = fixture.nativeElement;
  const left = root.querySelector('.cgf-left') as HTMLElement;
  const right = root.querySelector('.cgf-right') as HTMLElement;
  const center = root.querySelector('.cgf-center') as HTMLElement;

  const result = {
    isWide: getComputedStyle(root.querySelector('.cgf-clusters')!).display === 'contents',
    leftWraps: getComputedStyle(left).flexWrap === 'wrap',
    // > 0 means the column is narrower than the controls in it, and they spill over the
    // name box beside it.
    leftOverflow: left.scrollWidth - left.clientWidth,
    rightOverflow: right.scrollWidth - right.clientWidth,
    // Negative means a cluster's last control has crossed into the box.
    gapLeftToBox: Math.round(
      center.getBoundingClientRect().left - left.getBoundingClientRect().right,
    ),
    gapRightToBox: Math.round(
      right.getBoundingClientRect().left - center.getBoundingClientRect().right,
    ),
    // The captions are the row the eye follows, so every one of them has to share a line.
    // No stacked column is excused any more: nothing stacks.
    distinctLabelTops: new Set(
      Array.from(root.querySelectorAll('.cgf-label')).map((l) =>
        Math.round(l.getBoundingClientRect().top),
      ),
    ).size,
    // A caption block that differs between the bar's own columns and the projected ones is
    // what staggered them before the two definitions were merged into one.
    distinctLabelHeights: new Set(
      Array.from(root.querySelectorAll('.cgf-label')).map((l) =>
        Math.round(l.getBoundingClientRect().height),
      ),
    ).size,
    captions: Array.from(root.querySelectorAll('.cgf-label')).map((l) =>
      (l.textContent ?? '').trim(),
    ),
    // The facet band's width. It is pinned to a fixed 302px BELOW $bp-phone so the block
    // renders identically in every host that mounts it (verify-same.js holds that at 0
    // differing pixels across four contexts). That pin was once written without the
    // breakpoint, which left a 302px phone column stranded in the middle of a 1258px
    // desktop bar on every page with facets — the deck, the collection and home at once.
    facetsWidth: Math.round(
      (root.querySelector('app-filter-facets') as HTMLElement)?.getBoundingClientRect().width ?? 0,
    ),
  };

  document.body.removeChild(fixture.nativeElement);
  return result;
}

describe('CardGridFiltersComponent layout', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));

  it('projects the page’s own controls into the bar', () => {
    // Guards every measurement below. If the projected groups silently failed to render —
    // a missing CommonModule leaves *ngFor inert — the bar would still lay out and each
    // geometry assertion would pass while measuring nothing that matters.
    const captions = layoutAt(1500).captions;
    expect(captions).toContain('Group By');
    expect(captions).toContain('Layout');
    expect(captions).toContain('Display');
    // Plus the bar's own: Set, Filters, Zoom and the name box.
    expect(captions.length).toBeGreaterThanOrEqual(6);
  });

  it('gives the facet band the bar’s width, not the phone column', () => {
    // Viewport-dependent by design: the 302px pin is a viewport media query, so this
    // asserts nothing on a phone-sized Karma window rather than asserting the opposite.
    if (window.matchMedia(PHONE_QUERY).matches) {
      pending('Karma viewport is phone-width; the 302px pin is correct there');
      return;
    }
    const wide = layoutAt(1500);
    expect(wide.facetsWidth).toBeGreaterThan(900);
  });

  it('lays the controls out on the bar once it is wide enough', () => {
    expect(layoutAt(1500).isWide).toBeTrue();
    // Below the breakpoint everything folds into the menu instead.
    for (const width of [375, 640, 744, 900, 1024, 1180, 1280, 1366, 1439]) {
      expect(layoutAt(width).isWide)
        .withContext(`${width}px keeps controls in the menu`)
        .toBeFalse();
    }
  });

  it('never lets the panel’s wrap reach the laid-out bar', () => {
    // The regression: `display: contents` keeps the DOM ancestry, so the panel's
    // `flex-wrap: wrap` matched here and broke the cluster onto a second line.
    expect(layoutAt(1500).leftWraps).toBeFalse();
    expect(layoutAt(1440).leftWraps).toBeFalse();
  });

  it('puts every caption on one line, whatever the controls under them measure', () => {
    // Group By (38px), Layout (34px), Set, Filters, Display (30px) and the taller name box
    // all differ in height. Top alignment is what keeps the captions on a single line; with
    // the columns centred they landed across a 20px spread on the deck.
    expect(layoutAt(1500).distinctLabelTops).toBe(1);
    expect(layoutAt(1440).distinctLabelTops).toBe(1);
  });

  it('gives every cluster the width its controls need, at any bar width', () => {
    // The deck's left cluster — Group By, Layout, Set, Filters — is wider than an equal
    // share of the bar. With `minmax(0, 1fr)` columns it was squeezed below its contents
    // and the Filters chip spilled 17px over the name box at 1366; an auto minimum makes
    // the column take the room it needs instead.
    for (const width of [1440, 1500, 1600, 1920]) {
      const l = layoutAt(width);
      expect(l.leftOverflow).withContext(`left cluster overflows at ${width}px`).toBe(0);
      expect(l.rightOverflow).withContext(`right cluster overflows at ${width}px`).toBe(0);
      expect(l.gapLeftToBox)
        .withContext(`left cluster sits on the name box at ${width}px`)
        .toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps both clusters clear of the centred box at every width', () => {
    for (const width of [1440, 1500, 1600, 1920]) {
      const l = layoutAt(width);
      expect(l.gapRightToBox)
        .withContext(`right cluster sits on the name box at ${width}px`)
        .toBeGreaterThanOrEqual(0);
    }
  });

  it('captions the bar’s own columns and the projected ones identically', () => {
    // Three copies of this pair had drifted to 10.5px, 9.5px and 9px, and the differing
    // caption heights were half of why the deck's columns sat at the wrong height.
    expect(layoutAt(1500).distinctLabelHeights).toBe(1);
  });
});

describe('Canvas toolbar without a query', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));
  for (const width of [744, 1280, 1920]) {
    it('aligns the controls on one band at ' + width + 'px without a phantom search column', () => {
      const fixture = TestBed.createComponent(HostComponent);
      fixture.componentInstance.width = width;
      fixture.componentInstance.showQuery = false;
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      const bar = fixture.nativeElement.querySelector('app-card-grid-filters') as HTMLElement;
      const left = bar.querySelector('.cgf-left')!.getBoundingClientRect();
      const right = bar.querySelector('.cgf-right')!.getBoundingClientRect();
      expect(bar.classList.contains('without-query')).toBeTrue();
      expect(bar.querySelector('.cgf-center')).toBeNull();
      expect(getComputedStyle(bar.querySelector('.cgf-menu-btn')!).display).toBe('none');
      expect(Math.abs(left.bottom - right.bottom)).toBeLessThanOrEqual(1);
      expect(right.left).toBeGreaterThanOrEqual(left.right);
      expect(right.right).toBeLessThanOrEqual(bar.getBoundingClientRect().right + 1);
      fixture.destroy();
    });
  }
});

describe('Refused-query notice', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));

  // 375: the phone bar (controls behind the button); 900: the narrow desktop bar, same
  // arrangement; 1500: the laid-out bar with the box in its own column.
  for (const width of [375, 900, 1500]) {
    it('shows one notice, right under the name box, at ' + width + 'px', () => {
      const fixture = TestBed.createComponent(HostComponent);
      fixture.componentInstance.width = width;
      fixture.componentInstance.queryError = 'Too many searches. Wait 3 seconds and try again.';
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      const bar = fixture.nativeElement.querySelector('app-card-grid-filters') as HTMLElement;
      const shown = Array.from(bar.querySelectorAll<HTMLElement>('.cgf-notice')).filter(
        (n) => getComputedStyle(n).display !== 'none',
      );
      const box = bar.querySelector('.filter-wrap')!.getBoundingClientRect();
      expect(shown.length).toBe(1);
      const text = shown[0].querySelector('span')!.getBoundingClientRect();
      // Below the box, within one line's gap, and starting under its left edge.
      expect(text.top).toBeGreaterThanOrEqual(box.bottom);
      expect(text.top - box.bottom).toBeLessThan(20);
      expect(text.left).toBeGreaterThan(box.left);
      expect(text.left - box.left).toBeLessThan(24);
      expect(text.right).toBeLessThanOrEqual(box.right + 1);
      fixture.destroy();
    });
  }

  it('leaves the controls button level with the name box on a narrow bar', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.width = 375;
    fixture.componentInstance.queryError =
      'The field Language must be a string with a maximum length of 32.';
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const bar = fixture.nativeElement.querySelector('app-card-grid-filters') as HTMLElement;
    const mid = (r: DOMRect) => r.top + r.height / 2;
    const button = bar.querySelector('.cgf-menu-btn')!.getBoundingClientRect();
    const box = bar.querySelector('.filter-wrap')!.getBoundingClientRect();
    expect(Math.abs(mid(button) - mid(box))).toBeLessThanOrEqual(1);
    fixture.destroy();
  });
});

/**
 * MtgEngine#525: the narrow bar's name box kept a 52px gutter on its right, mirrored from the
 * one the controls button needs on its left, so on a phone 52px of the row sat empty and the
 * placeholder had 74px of room at 320px. The gutter now mirrors only once the box is at its
 * 460px cap.
 */
describe('Narrow bar name box', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));

  function narrowBar(width: number) {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.width = width;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const bar = fixture.nativeElement.querySelector('app-card-grid-filters') as HTMLElement;
    const box = bar.querySelector('.filter-wrap')!.getBoundingClientRect();
    const center = bar.querySelector('.cgf-center')!.getBoundingClientRect();
    const button = bar.querySelector('.cgf-menu-btn')!.getBoundingClientRect();
    fixture.nativeElement.remove();
    fixture.destroy();
    return { box, center, button };
  }

  for (const width of [320, 375, 414, 500]) {
    it('fills the row beside the controls button at ' + width + 'px', () => {
      const { box, center, button } = narrowBar(width);
      expect(Math.round(center.right - box.right)).toBe(0);
      expect(Math.round(box.left - button.right)).toBeLessThanOrEqual(8);
    });
  }

  it('sits centred on the bar once it is at its 460px cap', () => {
    const { box, center } = narrowBar(900);
    expect(Math.round(box.width)).toBe(460);
    expect(Math.abs(box.left - center.left - (center.right - box.right))).toBeLessThanOrEqual(1);
  });
});

/**
 * MtgEngine#522: a host whose placeholder is shorter than the box's job names the field in
 * full through `searchLabel`; a host that gives none must not end up with a stray name.
 */
describe('Name box accessible name', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [CardGridFiltersComponent] }));

  function nameOf(searchLabel?: string) {
    const fixture = TestBed.createComponent(CardGridFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    if (searchLabel !== undefined) fixture.componentRef.setInput('searchLabel', searchLabel);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('.cgf-center .filter-input') as HTMLElement;
    const name = input.getAttribute('aria-label');
    fixture.destroy();
    return name;
  }

  it('is the host searchLabel', () => {
    expect(nameOf('Filter cards in this deck')).toBe('Filter cards in this deck');
  });

  it('is left to the placeholder when the host gives no searchLabel', () => {
    expect(nameOf()).toBeNull();
  });
});

/**
 * The collection's bar (MtgEngine#309): Sort chips, the owned-copy filters and the
 * collection's wider right cluster. At 1520px on master its right cluster ran 215px past
 * the bar, the chips sat in a centred band away from the name box, and the owned-copy
 * filters were auto-placed into the bar's grid cells, one ragged row per cell.
 */
describe('Collection bar layout (owned-copy filters)', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));

  type Fixture = ReturnType<typeof TestBed.createComponent<HostComponent>>;
  let fixture: Fixture | null = null;
  afterEach(() => {
    fixture?.destroy();
    fixture?.nativeElement.remove();
    fixture = null;
  });

  /** The collection's real control set: Group By and Layout left, Select/Group/Display right. */
  function renderCollectionBar(width: number, textScale = 1, rightW = 260): HTMLElement {
    fixture = TestBed.createComponent(HostComponent);
    const host = fixture.componentInstance;
    host.width = width;
    host.textScale = textScale;
    host.ownableTypes = true;
    host.sortControls = true;
    // The real pickers are text, so they grow with the text step; the probes follow.
    host.leftGroups = [
      { label: 'Group By', h: 32, w: Math.round(116 * textScale) },
      { label: 'Layout', h: 34, w: Math.round(112 * textScale) },
    ];
    host.rightW = rightW;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('app-card-grid-filters') as HTMLElement;
  }

  const rect = (root: HTMLElement, sel: string) => root.querySelector(sel)!.getBoundingClientRect();

  // Every width from the bar's breakpoint up to where master's single line first fit
  // (1700px still ran 35px over). Wider is covered by the captures up to 2560.
  // [width, text scale, right probe]. 160% text is the case the left cluster's wrap exists
  // for: at 100% the controls fit once the box has its own line. Measured in the running
  // app at 1520px and 160%, the right cluster is 455px (the probe plus the bar's own Zoom)
  // and an unwrapped left cluster ran 119px into it.
  for (const [width, scale, rightW] of [
    [1440, 1, 260],
    [1520, 1, 260],
    [1700, 1, 260],
    [1520, 1.6, 360],
  ]) {
    it(`keeps every control inside the bar at ${width}px, ${scale * 100}% text`, () => {
      const bar = renderCollectionBar(width, scale, rightW);
      expect(bar.querySelector('.cgf-clusters')).toBeNull();
      expect(bar.querySelector('.cgf-menu-btn')).toBeNull();
      expect(bar.scrollWidth - bar.clientWidth)
        .withContext('the bar scrolls sideways')
        .toBe(0);
      const right = bar.getBoundingClientRect().right;
      for (const group of Array.from(bar.querySelectorAll<HTMLElement>('.cgf-group'))) {
        const r = group.getBoundingClientRect();
        if (r.width === 0) continue;
        expect(r.right)
          .withContext(`${group.querySelector('.cgf-label')?.textContent} runs off the bar`)
          .toBeLessThanOrEqual(right + 1);
      }
    });
  }

  it('sets the Filters trigger beside the name box on a wide bar', () => {
    const bar = renderCollectionBar(1520);
    const box = rect(bar, '.filter-wrap');
    const chips = rect(bar, '.filters-trigger');
    // Right of the box, not in a band of their own under the whole bar.
    expect(chips.left).toBeGreaterThanOrEqual(box.right);
    expect(chips.left - box.right).toBeLessThan(24);
    expect(Math.abs(chips.top + chips.height / 2 - box.top - box.height / 2)).toBeLessThanOrEqual(
      1,
    );
  });

  it('keeps the fields on the control height, a row of them level', () => {
    const bar = renderCollectionBar(1520);
    bar.classList.add('ctl-panel');
    bar.querySelector<HTMLButtonElement>('.filters-trigger')!.click();
    fixture!.detectChanges();
    // The detached top layer uses the viewport, not the 1520px host probe.
    // Give it the desktop width even in Karma's smaller runner window. The row lengths at
    // real widths are measured in playwright/collection-panel.spec.ts (MtgEngine#407).
    bar.querySelector<HTMLElement>('.binder-panel')!.style.width = '670px';
    const controls = Array.from(
      bar.querySelectorAll<HTMLElement>('.owned-filters :is(select,input,.asm-btn)'),
    );
    expect(controls.length).toBe(5);
    for (const height of [36, 44]) {
      bar.style.setProperty('--ctl-h', height + 'px');
      for (const c of controls) expect(c.offsetHeight).toBe(height);
      // Set, Finish and Condition: the first row.
      const tops = controls.slice(0, 3).map((c) => c.getBoundingClientRect().top);
      expect(new Set(tops).size).toBe(1);
    }
  });

  it('gives the owned-copy filters one block, and the deck’s bar none at all', () => {
    expect(renderCollectionBar(1520).querySelectorAll('.owned-filters').length).toBe(1);
    fixture!.destroy();
    fixture!.nativeElement.remove();
    // The deck: no ownableTypes. Its bar used to carry an empty second block, a band of
    // padding under the facet chips with nothing in it.
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.width = 1520;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.owned-filters').length).toBe(0);
  });

  for (const width of [375, 900]) {
    it(`keeps View and Filters accessible at ${width}px`, () => {
      const bar = renderCollectionBar(width);
      const view = rect(bar, '.view-trigger'),
        filters = rect(bar, '.filters-trigger'),
        box = rect(bar, '.filter-wrap');
      expect(view.left).toBeGreaterThanOrEqual(filters.right);
      expect(filters.width).toBeGreaterThanOrEqual(44);
      expect(view.width).toBeGreaterThanOrEqual(44);
      expect(
        Math.abs(view.top + view.height / 2 - filters.top - filters.height / 2),
      ).toBeLessThanOrEqual(1);
      if (width === 375) expect(box.bottom).toBeLessThanOrEqual(filters.top);
      else expect(box.right).toBeLessThanOrEqual(filters.left);
    });
  }

  it('keeps each View row in a phone-width sheet at the largest text step', () => {
    const bar = renderCollectionBar(375, 1.6);
    bar.querySelector<HTMLButtonElement>('.view-trigger')!.click();
    fixture!.detectChanges();
    const menu = bar.querySelector<HTMLElement>('.view-panel')!;
    menu.style.width = '343px';
    expect(menu.matches(':popover-open')).toBeTrue();
    expect(menu.scrollWidth).toBe(menu.clientWidth);
    const inner = menu.getBoundingClientRect();
    for (const control of Array.from(menu.querySelectorAll<HTMLElement>('button,select,input'))) {
      const bounds = control.getBoundingClientRect();
      if (bounds.width === 0) continue;
      expect(bounds.left).withContext(control.textContent!).toBeGreaterThanOrEqual(inner.left);
      expect(bounds.right).withContext(control.textContent!).toBeLessThanOrEqual(inner.right);
    }
  });

  it('keeps facets out of the view menu', () => {
    const bar = renderCollectionBar(1400);
    expect(bar.querySelector('.cgf-clusters [data-chips]')).toBeNull();
    expect(bar.querySelectorAll('.binder-panel [data-chips=colors] button').length).toBe(7);
  });
});

import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { Component } from '@angular/core';
import { NgIf } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { SCRIM_GUARD_MS, TileQtySheetComponent } from './tile-qty-sheet.component';

@Component({
  standalone: true,
  imports: [NgIf, TileQtySheetComponent],
  template: `
    <button class="opener">Open</button>
    <app-tile-qty-sheet
      *ngIf="open"
      heading="Asmoranomardicadaistinaculdacar"
      (closed)="closes = closes + 1"
      (details)="details = details + 1"
    >
      <button class="projected">+</button>
    </app-tile-qty-sheet>
  `,
})
class HostComponent {
  open = true;
  closes = 0;
  details = 0;
}

describe('TileQtySheetComponent', () => {
  async function render() {
    await TestBed.configureTestingModule({
      providers: [{ provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false }],
      imports: [HostComponent],
    }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    return { fixture, dialog };
  }

  afterEach(() => TestBed.resetTestingModule());

  // A desktop browser has no home indicator; --safe-bottom stands in for
  // env(safe-area-inset-bottom), which is all it reads from on a phone.
  it('keeps its controls above the home indicator', async () => {
    document.documentElement.style.setProperty('--safe-bottom', '34px');
    try {
      await render();
      const sheet = document.querySelector<HTMLElement>('.qty-sheet')!;
      expect(getComputedStyle(sheet).paddingBottom).toBe('34px');
      // Layout box, not the client rect: the entry animation translates the sheet.
      expect(sheet.offsetTop + sheet.offsetHeight)
        .withContext('still runs to the bottom edge, under the indicator')
        .toBe(window.innerHeight);
    } finally {
      document.documentElement.style.removeProperty('--safe-bottom');
    }
  });

  it('is a modal dialog named by the card it is about', async () => {
    const { dialog } = await render();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent?.trim()).toBe('Asmoranomardicadaistinaculdacar');
  });

  it('sits on <body>, above the page’s stacking contexts, and leaves with the sheet', async () => {
    const { fixture } = await render();
    const scrim = document.querySelector('.qty-sheet-scrim')!;
    expect(scrim.parentElement).toBe(document.body);
    fixture.componentInstance.open = false;
    fixture.detectChanges();
    expect(scrim.isConnected).toBeFalse();
    const exit = document.querySelector('[data-leaving="sheet"]')!;
    expect(exit).toBeTruthy();
    expect(getComputedStyle(exit, '::before').animationDuration).toBe('0.2s');
    const style = getComputedStyle(exit.querySelector('.qty-sheet')!);
    expect(style.animationName).toBe('layer-sheet-out');
    expect(style.animationDuration).toBe('0.3s');
    expect(style.animationTimingFunction).toBe(style.getPropertyValue('--ease-drawer').trim());
  });

  it('puts focus inside the sheet, on its first control', async () => {
    const { dialog } = await render();
    expect(document.activeElement).toBe(dialog.querySelector('.qty-sheet-close'));
  });

  describe('with the clock held', () => {
    const opened = new Date(2026, 11, 14, 12, 0, 0, 0);
    const at = (ms: number) => jasmine.clock().mockDate(new Date(opened.getTime() + ms));

    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(opened);
    });
    afterEach(() => jasmine.clock().uninstall());

    it('closes on Escape, on Close and on the backdrop, but not on a tap inside', async () => {
      const { fixture, dialog } = await render();
      const host = fixture.componentInstance;
      at(SCRIM_GUARD_MS);

      dialog.querySelector<HTMLElement>('.projected')!.click();
      expect(host.closes).withContext('tap inside').toBe(0);

      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(host.closes).withContext('Escape').toBe(1);

      dialog.querySelector<HTMLElement>('.qty-sheet-close')!.click();
      expect(host.closes).withContext('Close').toBe(2);

      document.querySelector<HTMLElement>('.qty-sheet-scrim')!.click();
      expect(host.closes).withContext('backdrop').toBe(3);
    });

    // #248: the second tap of a quick double tap on a tile lands on the scrim that the
    // first tap just put under the finger. It must not dismiss the sheet it opened.
    it('ignores the backdrop until the opening tap is over', async () => {
      const { fixture } = await render();
      const host = fixture.componentInstance;
      const scrim = document.querySelector<HTMLElement>('.qty-sheet-scrim')!;

      scrim.click();
      expect(host.closes).withContext('the same instant').toBe(0);
      at(SCRIM_GUARD_MS - 1);
      scrim.click();
      expect(host.closes).withContext('just inside the guard').toBe(0);
      at(SCRIM_GUARD_MS);
      scrim.click();
      expect(host.closes).withContext('once the guard is over').toBe(1);
    });

    it('does not hold up Close or Escape, which a finger cannot hit by accident', async () => {
      const { fixture, dialog } = await render();
      dialog.querySelector<HTMLElement>('.qty-sheet-close')!.click();
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(fixture.componentInstance.closes).toBe(2);
    });
  });

  it('offers Card details as a full-width 44px button after the controls', async () => {
    const { fixture, dialog } = await render();
    const details = dialog.querySelector<HTMLButtonElement>('.qty-sheet-details')!;
    expect(details.textContent?.trim()).toBe('Card details');
    expect(details.type).toBe('button');
    expect(details.compareDocumentPosition(dialog.querySelector('.projected')!))
      .withContext('after the projected controls')
      .toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(details.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);

    details.click();
    expect(fixture.componentInstance.details).toBe(1);
    expect(fixture.componentInstance.closes).withContext('the host decides what closes').toBe(0);
  });

  // MtgEngine#418: "CARD DETAILS" here beside "Save card details" in the card modal. The
  // button reads in sentence case at the control label type, like every other action.
  it('sets Card details in the control label type, not the dialog caps', async () => {
    const { dialog } = await render();
    const details = dialog.querySelector<HTMLButtonElement>('.qty-sheet-details')!;
    const style = getComputedStyle(details);
    const root = getComputedStyle(document.documentElement);
    expect(style.textTransform).toBe('none');
    expect(style.letterSpacing).toBe('normal');
    expect(style.fontWeight).toBe(root.getPropertyValue('--ctl-font-weight').trim());
    expect(style.fontSize).toBe(root.getPropertyValue('--ctl-font-size').trim());
    expect(style.borderRadius).toBe(root.getPropertyValue('--ctl-radius').trim());
  });

  // The sheet sits on <body>, so a host's own nested styles cannot reach the controls it
  // projects; the sheet sizes them itself. The strip's 22px buttons become finger-sized.
  it('makes the projected strip controls 44px targets', async () => {
    await TestBed.configureTestingModule({ imports: [StripHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(StripHostComponent);
    fixture.detectChanges();
    for (const sel of ['.ctrl-btn', '.plain-btn']) {
      const r = document.querySelector<HTMLElement>(`.qty-sheet ${sel}`)!.getBoundingClientRect();
      expect(r.width).withContext(`${sel} width`).toBeGreaterThanOrEqual(44);
      expect(r.height).withContext(`${sel} height`).toBeGreaterThanOrEqual(44);
    }
  });

  // A tap focuses nothing, and an edit in the sheet can rebuild the tile, so the sheet
  // finds the tile's open button by its key when it closes. Keys are deck group keys, which
  // can hold a user's tag name, quotes included.
  it('returns focus to the open button of the tile its key names, found at close', async () => {
    await TestBed.configureTestingModule({ imports: [KeyedHostComponent] }).compileComponents();
    const page = document.createElement('div');
    document.body.appendChild(page);
    try {
      const fixture = TestBed.createComponent(KeyedHostComponent);
      fixture.detectChanges();
      page.innerHTML =
        '<div data-tile-key="x"><button class="card-open">wrong tile</button></div>' +
        '<div data-tile-key="tag-&quot;A&quot;/0"><button class="flip">flip</button>' +
        '<button class="card-open">Bolt</button></div>';
      fixture.componentInstance.open = false;
      fixture.detectChanges();
      expect(document.activeElement?.textContent).toBe('Bolt');
    } finally {
      page.remove();
    }
  });
});

@Component({
  standalone: true,
  imports: [NgIf, TileQtySheetComponent],
  template: `<app-tile-qty-sheet
    *ngIf="open"
    heading="Bolt"
    tileKey='tag-"A"/0'
  ></app-tile-qty-sheet>`,
})
class KeyedHostComponent {
  open = true;
}

@Component({
  standalone: true,
  imports: [TileQtySheetComponent],
  template: `
    <app-tile-qty-sheet heading="Strip">
      <div class="ctrl-row">
        <button class="ctrl-btn">−</button>
        <span class="ctrl-label">1</span>
      </div>
      <button class="plain-btn">+</button>
    </app-tile-qty-sheet>
  `,
})
class StripHostComponent {}

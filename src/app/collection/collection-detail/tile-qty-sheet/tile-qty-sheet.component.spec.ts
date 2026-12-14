import { Component } from '@angular/core';
import { NgIf } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { TileQtySheetComponent } from './tile-qty-sheet.component';

@Component({
  standalone: true,
  imports: [NgIf, TileQtySheetComponent],
  template: `
    <button class="opener">Open</button>
    <app-tile-qty-sheet
      *ngIf="open"
      heading="Asmoranomardicadaistinaculdacar"
      (closed)="closes = closes + 1"
    >
      <button class="projected">+</button>
    </app-tile-qty-sheet>
  `,
})
class HostComponent {
  open = true;
  closes = 0;
}

describe('TileQtySheetComponent', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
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
    expect(document.querySelector('.qty-sheet-scrim')).toBeNull();
  });

  it('puts focus inside the sheet, on its first control', async () => {
    const { dialog } = await render();
    expect(document.activeElement).toBe(dialog.querySelector('.qty-sheet-close'));
  });

  it('closes on Escape, on Close and on the backdrop, but not on a tap inside', async () => {
    const { fixture, dialog } = await render();
    const host = fixture.componentInstance;

    dialog.querySelector<HTMLElement>('.projected')!.click();
    expect(host.closes).withContext('tap inside').toBe(0);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.closes).withContext('Escape').toBe(1);

    dialog.querySelector<HTMLElement>('.qty-sheet-close')!.click();
    expect(host.closes).withContext('Close').toBe(2);

    document.querySelector<HTMLElement>('.qty-sheet-scrim')!.click();
    expect(host.closes).withContext('backdrop').toBe(3);
  });
});

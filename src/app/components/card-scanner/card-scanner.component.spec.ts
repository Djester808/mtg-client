import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CardScannerComponent } from './card-scanner.component';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';

describe('CardScannerComponent — dialog semantics', () => {
  let fixture: ComponentFixture<CardScannerComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardScannerComponent],
      providers: [
        { provide: CardApiService, useValue: {} },
        { provide: PrintingsService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(CardScannerComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('is a modal dialog labelled by its title, with focus moved inside it', () => {
    const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('Scan Card');
    expect(dialog.contains(document.activeElement)).toBeTrue();
  });

  it('the icon-only close button is named "Close"', () => {
    const close = el.querySelector<HTMLButtonElement>('.scanner-close')!;
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(document.activeElement).toBe(close);
  });

  // The overlay covers the screen above the bar and centres the modal in what it leaves.
  // A desktop browser has no notch: the --safe-* tokens stand in for env(safe-area-inset-*).
  it('centres the modal inside the safe area, clear of the island and the home indicator', () => {
    const root = document.documentElement;
    const insets = { top: '59px', right: '21px', bottom: '34px', left: '13px' };
    Object.entries(insets).forEach(([edge, v]) => root.style.setProperty(`--safe-${edge}`, v));
    try {
      const overlay = getComputedStyle(el.querySelector('.scanner-overlay')!);
      expect(overlay.paddingTop).toBe('59px');
      expect(overlay.paddingRight).toBe('21px');
      expect(overlay.paddingBottom).toBe('34px');
      expect(overlay.paddingLeft).toBe('13px');
    } finally {
      Object.keys(insets).forEach((edge) => root.style.removeProperty(`--safe-${edge}`));
    }
  });

  it('Escape closes the scanner', () => {
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    el.querySelector('.scanner-modal')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(closed).toBe(1);
  });
});

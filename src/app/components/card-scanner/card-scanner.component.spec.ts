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

  it('Escape closes the scanner', () => {
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    el.querySelector('.scanner-modal')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(closed).toBe(1);
  });
});

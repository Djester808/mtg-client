import { TestBed } from '@angular/core/testing';
import { TermsDialogComponent } from './terms-dialog.component';

describe('TermsDialogComponent', () => {
  let closed: number;
  const open = () => {
    const fixture = TestBed.createComponent(TermsDialogComponent);
    closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => spyOn(history, 'back'));

  it('is a modal window named by its title, over the page', () => {
    const page = document.createElement('section');
    document.body.append(page);
    const fixture = TestBed.createComponent(TermsDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    page.append(host);
    fixture.detectChanges();
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = dialog.getAttribute('aria-labelledby')!;
    expect(document.getElementById(title)!.textContent).toBe('Terms of use');
    expect(host.parentElement).withContext('out of the page, over it').toBe(document.body);
    fixture.destroy();
    page.remove();
  });

  it('asks to close on Escape, on Close and on a press outside, not on a press inside', () => {
    const fixture = open();
    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLElement>('.terms-body')!.click();
    expect(closed).withContext('inside').toBe(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    host.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    host.querySelector<HTMLElement>('.terms-overlay')!.click();
    expect(closed).toBe(3);
    fixture.destroy();
  });

  it('holds a history entry: Back closes it, and closing gives the entry back', () => {
    const fixture = open();
    expect(history.state.terms).toBeTrue();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closed).withContext('a layer over it was left').toBe(0);
    fixture.destroy();
    expect(history.back).toHaveBeenCalledTimes(1);

    const second = open();
    history.replaceState({}, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closed).withContext('Back').toBe(1);
    second.destroy();
    expect(history.back).withContext('already left').toHaveBeenCalledTimes(1);
  });
});

import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { CollectionSelectBarComponent } from './collection-select-bar.component';

/** Why Move to… and Edit… are off, as the bar says it (MtgEngine#1033). */
describe('CollectionSelectBarComponent — the reason they are off', () => {
  let fixture: ComponentFixture<CollectionSelectBarComponent>;
  let bar: HTMLElement;

  function hold(value: 'loading' | 'failed' | '') {
    fixture.componentRef.setInput('hold', value);
    fixture.detectChanges();
  }
  const pass = (ms: number) => {
    tick(ms);
    fixture.detectChanges();
  };
  const said = () => bar.querySelector('[role="status"]')!.textContent!.trim();
  const off = () => bar.querySelector<HTMLButtonElement>('.select-edit-btn')!.disabled;

  beforeEach(() => {
    fixture = TestBed.createComponent(CollectionSelectBarComponent);
    fixture.componentRef.setInput('count', 1);
    fixture.componentRef.setInput('total', 2);
    bar = fixture.nativeElement as HTMLElement;
    document.body.appendChild(bar);
    fixture.detectChanges();
  });
  afterEach(() => bar.remove());

  it('offers Select all without a number, and off, when no card is shown', () => {
    fixture.componentRef.setInput('count', 0);
    fixture.componentRef.setInput('total', 0);
    fixture.detectChanges();
    const all = bar.querySelector<HTMLButtonElement>('.select-all')!;
    expect(all.textContent!.trim()).toBe('Select all');
    expect(all.disabled).toBeTrue();
  });

  it('switches the buttons off at once but says nothing of a quick answer', fakeAsync(() => {
    const height = bar.offsetHeight;
    hold('loading');
    expect(off()).toBeTrue();
    pass(500);
    expect(said()).toBe('');
    expect(bar.offsetHeight).toBe(height);
    hold('');
    pass(1000);
    expect(off()).toBeFalse();
    expect(said()).toBe('');
    expect(bar.offsetHeight).toBe(height);
  }));

  it('says the list is loading 600 ms after the buttons went off', fakeAsync(() => {
    const height = bar.offsetHeight;
    hold('loading');
    pass(599);
    expect(said()).toBe('');
    pass(1);
    expect(said()).toBe('Move and Edit are off while the list loads.');
    expect(bar.offsetHeight).toBeGreaterThan(height);
    hold('');
    expect(said()).toBe('');
  }));

  it('starts the 600 ms again when another request goes out', fakeAsync(() => {
    hold('loading');
    pass(400);
    fixture.componentRef.setInput('request', 2);
    fixture.detectChanges();
    pass(599);
    expect(said()).toBe('');
    pass(1);
    expect(said()).toBe('Move and Edit are off while the list loads.');
    // The line is already up: a further request leaves it there.
    fixture.componentRef.setInput('request', 3);
    fixture.detectChanges();
    expect(said()).toBe('Move and Edit are off while the list loads.');
    hold('');
  }));

  it('waits for no line while the buttons are on', fakeAsync(() => {
    fixture.componentRef.setInput('request', 2);
    fixture.detectChanges();
    pass(700);
    expect(said()).toBe('');
    // A timer started here would be left running and fail this fakeAsync test.
  }));

  it('stops the wait for the line when the bar goes', fakeAsync(() => {
    hold('loading');
    pass(1);
    fixture.destroy();
    // fakeAsync fails a test that leaves a timer behind.
  }));

  it('says at once that the list did not load, in the line and the tooltips', fakeAsync(() => {
    hold('loading');
    hold('failed');
    expect(said()).toBe('Move and Edit are off. The list did not load.');
    for (const button of ['.select-move-btn', '.select-edit-btn'])
      expect(bar.querySelector(button)!.getAttribute('title')).toBe('Off: the list did not load');
    pass(600);
  }));

  it('gives the reason after the sentence and holds Try again for a named wait', fakeAsync(() => {
    let retries = 0;
    fixture.componentInstance.retry.subscribe(() => retries++);
    fixture.componentRef.setInput('failed', 'Too many requests. Try again in 2 seconds.');
    hold('failed');
    const retry = () => bar.querySelector<HTMLButtonElement>('.select-retry')!;
    expect(said()).toBe(
      'Move and Edit are off. The list did not load. Too many requests. Try again in 2 seconds.',
    );
    expect(retry().getAttribute('aria-disabled')).toBe('true');
    retry().click();
    expect(retries).toBe(0);
    pass(2000);
    expect(said()).toContain('You can try again now.');
    expect(retry().getAttribute('aria-disabled')).toBeNull();
    retry().click();
    expect(retries).toBe(1);
  }));
});

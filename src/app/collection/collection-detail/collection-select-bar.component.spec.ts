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

  it('says at once that the list did not load, in the line and the tooltips', fakeAsync(() => {
    hold('loading');
    hold('failed');
    expect(said()).toBe('Move and Edit are off. The list did not load.');
    for (const button of ['.select-move-btn', '.select-edit-btn'])
      expect(bar.querySelector(button)!.getAttribute('title')).toBe('Off: the list did not load');
    pass(600);
  }));
});

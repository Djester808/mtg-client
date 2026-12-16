import { TestBed } from '@angular/core/testing';
import { SetIconComponent } from './set-icon.component';

describe('SetIconComponent', () => {
  it('recovers when the same picker switches from a missing symbol to another set', () => {
    const fixture = TestBed.createComponent(SetIconComponent);
    const image = (): HTMLImageElement | null => fixture.nativeElement.querySelector('img');
    fixture.componentRef.setInput('setCode', 'zzz');
    fixture.detectChanges();
    image()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(image()).toBeNull();

    fixture.componentRef.setInput('setName', 'Unavailable symbol');
    fixture.detectChanges();
    expect(image()).toBeNull();

    fixture.componentRef.setInput('setCode', 'MH3');
    fixture.detectChanges();
    expect(image()?.src).toBe('https://svgs.scryfall.io/sets/mh3.svg');
    expect(image()?.alt).toBe('');
  });
});

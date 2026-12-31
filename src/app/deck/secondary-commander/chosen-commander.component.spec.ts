import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { ChosenCommanderComponent } from './chosen-commander.component';

describe('ChosenCommanderComponent', () => {
  it('says each rule its commander breaks, and nothing when it breaks none', () => {
    TestBed.configureTestingModule({ providers: [provideMockStore()] });
    const fixture = TestBed.createComponent(ChosenCommanderComponent);
    fixture.componentRef.setInput('card', {
      oracleId: 'oracle-1',
      cardDetails: makeCard({ name: 'Acornelia' }),
    } as CollectionCardDto);
    fixture.detectChanges();
    const words = () => fixture.nativeElement.querySelector('.rule-reason')?.textContent.trim();
    expect(words()).toBeUndefined();

    fixture.componentRef.setInput('problems', ['Banned', 'Off color']);
    fixture.detectChanges();

    expect(words()).toBe('Banned · Off color');
    fixture.destroy();
  });

  it('shows an icon for a failed picture in the same box, and says so on its button', () => {
    TestBed.configureTestingModule({ providers: [provideMockStore()] });
    const fixture = TestBed.createComponent(ChosenCommanderComponent);
    const card = {
      oracleId: 'oracle-1',
      cardDetails: makeCard({ name: 'Acornelia', imageUriNormal: '/gone.jpg' }),
    } as CollectionCardDto;
    fixture.componentRef.setInput('card', card);
    const host: HTMLElement = fixture.nativeElement;
    document.body.append(host);
    fixture.detectChanges();
    const picture = host.querySelector<HTMLButtonElement>('.picture')!;
    const size = () => {
      const box = picture.getBoundingClientRect();
      return [box.width, box.height];
    };
    const before = size();
    expect(picture.getAttribute('aria-description')).toBeNull();

    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(picture.querySelector('.bi-image')!.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(picture.textContent!.trim()).toBe('');
    expect(picture.getAttribute('aria-description')).toBe("Picture didn't load");
    expect(size()).toEqual(before);
    expect(before[1]).toBeGreaterThan(0);
    fixture.destroy();
    host.remove();
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PrintingDto } from '../../models/card.models';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { CardPrintingsComponent } from './card-printings.component';

function makePrinting(overrides: Partial<PrintingDto> = {}): PrintingDto {
  return {
    scryfallId: 'scryfall-1',
    setCode: 'm21',
    setName: 'Core Set 2021',
    collectorNumber: '123',
    imageUriSmall: null,
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriNormalBack: null,
    oracleText: null,
    flavorText: null,
    artist: null,
    manaCost: null,
    ...overrides,
  };
}

const many = (n: number) =>
  Array.from({ length: n }, (_, i) => makePrinting({ scryfallId: `s${i}` }));

describe('CardPrintingsComponent', () => {
  let fixture: ComponentFixture<CardPrintingsComponent>;
  let component: CardPrintingsComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardPrintingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(CardPrintingsComponent);
    component = fixture.componentInstance;
  });

  it('carouselCanPrev is false when at start', () => {
    component.printings = many(3);
    expect(component.carouselCanPrev).toBeFalse();
  });

  it('carouselCanNext is false when all fit on one page', () => {
    component.printings = many(2);
    expect(component.carouselCanNext).toBeFalse();
  });

  it('carouselCanNext is true when more printings exist beyond page', () => {
    component.printings = many(6);
    expect(component.carouselCanNext).toBeTrue();
  });

  it('carouselNext advances by CAROUSEL_PAGE and carouselPrev retreats', () => {
    component.printings = many(10);
    component.carouselNext();
    expect(component.carouselStart).toBe(component.CAROUSEL_PAGE);
    component.carouselPrev();
    expect(component.carouselStart).toBe(0);
  });

  it('starts again at the first page for another card', () => {
    fixture.componentRef.setInput('printings', many(10));
    fixture.componentRef.setInput('oracleId', 'first');
    fixture.detectChanges();
    component.carouselNext();
    fixture.componentRef.setInput('oracleId', 'second');
    fixture.detectChanges();
    expect(component.carouselStart).toBe(0);
  });

  it('recognizes etched-only ownership of a printing', () => {
    const ownership = TestBed.inject(CollectionOwnershipService);
    spyOn(ownership, 'count').and.returnValue({ normal: 0, foil: 0, etched: 1 });
    expect(component.ownsPrinting('etched-printing')).toBeTrue();
  });

  it('flips a printing without also choosing it', () => {
    const p = makePrinting({ imageUriNormalBack: 'back.jpg' });
    fixture.componentRef.setInput('printings', [p]);
    fixture.detectChanges();
    const flips: PrintingDto[] = [];
    const picks: PrintingDto[] = [];
    component.printingFlip.subscribe((x) => flips.push(x));
    component.printingSelect.subscribe((x) => picks.push(x));
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.chip-dfc-badge')!
      .click();
    expect(flips).toEqual([p]);
    expect(picks).toEqual([]);
  });
});

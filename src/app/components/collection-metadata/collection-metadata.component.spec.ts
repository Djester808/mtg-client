import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject, of, throwError } from 'rxjs';
import { CollectionMetadataComponent } from './collection-metadata.component';
import { setPointer, StyledFrame, styledFrame } from '../../testing/styled-frame';
import {
  CollectionMetadata,
  CollectionMetadataApiService,
} from '../../services/collection-metadata-api.service';

// The owned-details form in the card modal (MtgEngine#121): language from the API's list,
// tags as removable chips with a visible 20 limit, and no per-finish notes box.
describe('Owned card details form', () => {
  let api: jasmine.SpyObj<CollectionMetadataApiService>;
  let http: HttpTestingController;
  let fixture: ComponentFixture<CollectionMetadataComponent>;
  let el: HTMLElement;

  const tagsOf = (n: number) => Array.from({ length: n }, (_, i) => `tag${i + 1}`);
  function open(stored: Partial<CollectionMetadata> = {}, languages = true) {
    api.get.and.returnValue(
      of({
        language: 'en',
        condition: null,
        purchasePrice: null,
        currency: null,
        tags: [],
        ...stored,
      }),
    );
    fixture = TestBed.createComponent(CollectionMetadataComponent);
    fixture.componentRef.setInput('collectionId', 'c1');
    fixture.componentRef.setInput('rowId', 'r1');
    fixture.detectChanges();
    const req = http.expectOne('/api/collections/languages');
    if (languages)
      req.flush([
        { code: 'en', name: 'English' },
        { code: 'ja', name: 'Japanese' },
        { code: 'tlh', name: 'Klingon' },
      ]);
    else req.flush('down', { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    el = fixture.nativeElement;
  }
  const chips = () =>
    Array.from(el.querySelectorAll('.tag-chip-name')).map((c) => c.textContent?.trim());
  const count = () => el.querySelector('.tag-count')?.textContent?.trim();
  const message = () => el.querySelector('.tag-message')?.textContent?.trim() ?? '';
  const draft = () => el.querySelector('input[name=tagDraft]') as HTMLInputElement;
  const save = () => el.querySelector('button[type=submit]') as HTMLButtonElement;
  function type(text: string, key = 'Enter') {
    draft().value = text;
    draft().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const e = new KeyboardEvent('keydown', { key, cancelable: true });
    draft().dispatchEvent(e);
    fixture.detectChanges();
    return e;
  }
  function submit() {
    save().click();
    fixture.detectChanges();
  }
  const sent = () => api.update.calls.mostRecent().args[2];

  beforeEach(() => {
    api = jasmine.createSpyObj('CollectionMetadataApiService', ['get', 'update']);
    api.update.and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      imports: [CollectionMetadataComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        // The Location picker (canFile) reads the session for its list.
        provideMockStore({ initialState: { auth: { token: 'session' } } }),
        { provide: CollectionMetadataApiService, useValue: api },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });

  it('requests a decimal keypad and keeps the native price range and cent step', async () => {
    open({ currency: 'USD' });
    await fixture.whenStable();
    const price = el.querySelector<HTMLInputElement>('input[name=purchasePrice]')!;
    expect(price.inputMode).toBe('decimal');
    expect(getComputedStyle(price).appearance).toBe('textfield');
    function enter(value: string) {
      price.value = value;
      price.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      submit();
    }
    for (const value of ['-0.01', '21474836.48', '0.123']) {
      enter(value);
      expect(api.update).withContext(value).not.toHaveBeenCalled();
    }
    for (const value of ['0', '21474836.47', '19.99', '']) {
      enter(value);
      expect(api.update).withContext(value).toHaveBeenCalledTimes(1);
      expect(sent().purchasePrice).toBe(value ? Number(value) : null);
      expect(sent().currency).toBe(value ? 'USD' : null);
      api.update.calls.reset();
    }
  });

  describe('language', () => {
    const button = () => el.querySelector('.cm-language .asm-btn') as HTMLButtonElement;

    it('is a select of the API languages by name, and saves the code picked', () => {
      open({ language: 'ja' });
      expect(el.querySelector('input[name=language]')).toBeNull();
      expect(button().textContent).toContain('Japanese');
      expect(button().getAttribute('aria-label')).toBe('Language of these copies: Japanese');
      button().click();
      fixture.detectChanges();
      const items = Array.from(document.body.querySelectorAll('.asm-menu .app-menu-item'));
      expect(items.map((i) => i.textContent?.trim())).toEqual(['English', 'Japanese', 'Klingon']);
      (items[2] as HTMLButtonElement).click();
      fixture.detectChanges();
      submit();
      expect(sent().language).toBe('tlh');
    });

    it('keeps the stored code, and saves it unchanged, when the list cannot load', () => {
      open({ language: 'ja' }, false);
      expect(button().textContent?.trim()).toBe('ja');
      submit();
      expect(sent().language).toBe('ja');
    });
  });

  describe('tags', () => {
    it('shows each stored tag as a chip with a count out of 20', () => {
      open({ tags: ['Trade', 'Binder'] });
      expect(chips()).toEqual(['Trade', 'Binder']);
      expect(count()).toBe('2/20');
      expect(message()).toBe('');
      expect(el.querySelector('input[name=tags]')).toBeNull();
    });

    it('shows no chips and 0/20 when the card has none', () => {
      open();
      expect(el.querySelectorAll('.tag-chip').length).toBe(0);
      expect(count()).toBe('0/20');
    });

    it('adds a trimmed tag on Enter without submitting the form, and saves the list', () => {
      open({ tags: ['Trade'] });
      const e = type('  Staples  ');
      expect(e.defaultPrevented).toBeTrue();
      expect(api.update).not.toHaveBeenCalled();
      expect(chips()).toEqual(['Trade', 'Staples']);
      expect(draft().value).toBe('');
      expect(count()).toBe('2/20');
      submit();
      expect(sent().tags).toEqual(['Trade', 'Staples']);
    });

    it('adds on a comma, and adds every part of a pasted list', () => {
      open();
      const e = type('Deck', ',');
      expect(e.defaultPrevented).toBeTrue();
      expect(chips()).toEqual(['Deck']);
      draft().value = 'a, b,, c';
      draft().dispatchEvent(new Event('input'));
      (el.querySelector('.tag-add') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(chips()).toEqual(['Deck', 'a', 'b', 'c']);
    });

    it('lets other keys type normally', () => {
      open();
      const e = type('x', 'a');
      expect(e.defaultPrevented).toBeFalse();
      expect(chips()).toEqual([]);
    });

    it('refuses a tag already on the card in any case, and says so', () => {
      open({ tags: ['Trade'] });
      type('trade');
      expect(chips()).toEqual(['Trade']);
      expect(message()).toBe('“trade” is already a tag.');
      type('New');
      expect(message()).toBe('');
    });

    it('refuses a tag over 64 characters, and says so', () => {
      open();
      type('x'.repeat(65));
      expect(chips()).toEqual([]);
      expect(message()).toBe('A tag can be up to 64 characters.');
      type('y'.repeat(64));
      expect(chips()).toEqual(['y'.repeat(64)]);
    });

    it('ignores a blank entry', () => {
      open();
      type('   ');
      expect(chips()).toEqual([]);
      expect(message()).toBe('');
    });

    it('keeps focus on the next or previous removal control and then the empty tag field', () => {
      open({ tags: ['Trade', 'Binder', 'Deck'] });
      const removeAt = (index: number) => {
        const control = el.querySelectorAll<HTMLButtonElement>('.tag-chip-remove')[index];
        control.focus();
        control.click();
        fixture.detectChanges();
        return document.activeElement?.getAttribute('aria-label');
      };
      expect(removeAt(1)).toBe('Remove tag Deck');
      expect(removeAt(1)).toBe('Remove tag Trade');
      expect(removeAt(0)).toBe('Add a tag');
    });

    it('removes a chip with its named button', () => {
      open({ tags: ['Trade', 'Binder', 'Deck'] });
      const remove = el.querySelectorAll('.tag-chip-remove')[1] as HTMLButtonElement;
      expect(remove.getAttribute('aria-label')).toBe('Remove tag Binder');
      remove.click();
      fixture.detectChanges();
      expect(chips()).toEqual(['Trade', 'Deck']);
      expect(count()).toBe('2/20');
      submit();
      expect(sent().tags).toEqual(['Trade', 'Deck']);
    });

    it('blocks a 21st tag at the limit, says why, and still saves the 20', () => {
      open({ tags: tagsOf(19) });
      expect(draft().disabled).toBeFalse();
      expect(el.querySelector('.tag-limit')).toBeNull();
      type('twenty');
      expect(count()).toBe('20/20');
      expect(draft().disabled).toBeTrue();
      expect((el.querySelector('.tag-add') as HTMLButtonElement).disabled).toBeTrue();
      expect(el.querySelector('.tag-limit')?.textContent?.trim()).toBe(
        '20 of 20 tags. Remove one to add another.',
      );
      fixture.componentInstance.tagDraft = 'one more';
      fixture.componentInstance.addTags();
      fixture.detectChanges();
      expect(chips().length).toBe(20);
      expect(save().disabled).toBeFalse();
      submit();
      expect(sent().tags.length).toBe(20);
    });

    it('stops a pasted list at 20 and says the rest did not fit', () => {
      open({ tags: tagsOf(18) });
      type('x, y, z');
      expect(chips().slice(18)).toEqual(['x', 'y']);
      expect(message()).toBe('A card can have up to 20 tags.');
    });

    it('keeps all inherited tags when saving and allows a partial trim above 20', () => {
      open({ tags: tagsOf(22) });
      expect(chips().length).toBe(22);
      expect(count()).toBe('22/20');
      expect(draft().disabled).toBeTrue();
      expect((el.querySelector('.tag-add') as HTMLButtonElement).disabled).toBeTrue();
      expect(el.querySelector('.tag-limit')?.textContent?.trim()).toBe(
        'You can keep these 22 tags. Remove 3 to add another.',
      );
      expect(save().disabled).toBeFalse();
      submit();
      expect(sent().tags).toEqual(tagsOf(22));
      (el.querySelectorAll('.tag-chip-remove')[0] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el.querySelector('.tag-limit')?.textContent?.trim()).toBe(
        'You can keep these 21 tags. Remove 2 to add another.',
      );
      expect(draft().disabled).toBeTrue();
      fixture.componentInstance.tagDraft = 'replacement';
      fixture.componentInstance.addTags();
      fixture.detectChanges();
      expect(save().disabled).toBeFalse();
      submit();
      expect(sent().tags).toEqual(tagsOf(22).slice(1));
      (el.querySelectorAll('.tag-chip-remove')[0] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(count()).toBe('20/20');
      expect(save().disabled).toBeFalse();
      submit();
      expect(sent().tags).toEqual(tagsOf(22).slice(2));
    });
  });

  it('has no per-finish notes box and sends no notes', () => {
    open({ tags: ['Trade'] });
    expect(el.querySelector('textarea')).toBeNull();
    submit();
    expect('notes' in sent()).toBeFalse();
  });

  it('names its finish and condition selects and saves what is picked', () => {
    open({ condition: 'LP' });
    const condition = el.querySelector('.cm-condition .asm-btn') as HTMLButtonElement;
    expect(condition.getAttribute('aria-label')).toBe('Condition: Lightly played');
    expect(
      (el.querySelector('.cm-finish .asm-btn') as HTMLButtonElement).getAttribute('aria-label'),
    ).toBe('Finish: Regular');
    condition.click();
    fixture.detectChanges();
    const items = Array.from(document.body.querySelectorAll('.asm-menu .app-menu-item'));
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      'Not specified',
      'Near mint',
      'Lightly played',
      'Moderately played',
      'Heavily played',
      'Damaged',
    ]);
    (items[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    submit();
    expect(sent().condition).toBe('NM');
  });

  it('offers only the finishes the row owns, named, and loads the one picked', () => {
    fixture = TestBed.createComponent(CollectionMetadataComponent);
    api.get.and.returnValue(
      of({ language: 'en', condition: null, purchasePrice: null, currency: null, tags: [] }),
    );
    fixture.componentRef.setInput('collectionId', 'c1');
    fixture.componentRef.setInput('rowId', 'r1');
    fixture.componentRef.setInput('quantities', {
      quantity: 1,
      quantityFoil: 2,
      quantityEtched: 1,
    } as never);
    fixture.detectChanges();
    http.expectOne('/api/collections/languages').flush([]);
    fixture.detectChanges();
    el = fixture.nativeElement;
    const page = fixture.componentInstance;
    expect(page.finishOptions).toBe(page.finishOptions);
    (el.querySelector('.cm-finish .asm-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    const items = Array.from(document.body.querySelectorAll('.asm-menu .app-menu-item'));
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Regular', 'Foil', 'Etched']);
    (items[2] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.get.calls.mostRecent().args).toEqual(['c1', 'r1', 'etched']);
    submit();
    expect(sent().finish).toBe('etched');
  });

  it('saves the code of every condition', () => {
    open();
    const codes: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      (el.querySelector('.cm-condition .asm-btn') as HTMLButtonElement).click();
      fixture.detectChanges();
      (document.body.querySelectorAll('.asm-menu .app-menu-item')[i] as HTMLButtonElement).click();
      fixture.detectChanges();
      submit();
      codes.push(sent().condition);
    }
    expect(codes).toEqual([null, 'NM', 'LP', 'MP', 'HP', 'DMG']);
  });

  // Two tests since MtgEngine#889: typing on takes a refusal's reason, so one field never
  // holds both a half-typed tag and a message.
  it('clears a half-typed tag when another finish loads', () => {
    open({ tags: ['Trade'] });
    draft().value = 'half';
    draft().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    fixture.componentInstance.selectFinish('foil');
    fixture.detectChanges();
    expect(draft().value).toBe('');
  });

  it("clears a refused tag's message when another finish loads", () => {
    open({ tags: ['Trade'] });
    type('trade');
    expect(message()).not.toBe('');
    fixture.componentInstance.selectFinish('foil');
    fixture.detectChanges();
    expect(message()).toBe('');
  });

  it('clears a refusal message when a chip is removed, and keeps the other chips in place', () => {
    open({ tags: ['Trade', 'Binder', 'Deck'] });
    const deck = el.querySelectorAll('.tag-chip')[2];
    type('trade');
    expect(message()).not.toBe('');
    (el.querySelectorAll('.tag-chip-remove')[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(message()).toBe('');
    expect(el.querySelectorAll('.tag-chip')[1]).toBe(deck);
  });

  it('does not save before any finish has loaded', () => {
    fixture = TestBed.createComponent(CollectionMetadataComponent);
    fixture.componentInstance.save();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('sends one save at a time', () => {
    open();
    api.update.and.returnValue(new Subject<void>());
    fixture.componentInstance.save();
    fixture.componentInstance.save();
    expect(api.update).toHaveBeenCalledTimes(1);
  });

  it('names the copies its language belongs to, unlike the add picker', () => {
    open({ language: 'ja' });
    expect(el.querySelector('.cm-language .cm-label')?.textContent?.trim()).toBe(
      'Language of these copies',
    );
    expect(el.querySelector('.cm-language .asm-btn')?.getAttribute('aria-label')).toBe(
      'Language of these copies: Japanese',
    );
  });

  it('explains disabled tag entry until there is room to add another', () => {
    open({ tags: tagsOf(21) });
    const reason = el.querySelector('.tag-limit') as HTMLElement;
    expect(reason.id).not.toBe('');
    expect(draft().getAttribute('aria-describedby')).toBe(reason.id);
    expect(el.querySelector('.tag-add')?.getAttribute('aria-describedby')).toBe(reason.id);
    expect(save().hasAttribute('aria-describedby')).toBeFalse();
    expect(document.getElementById(reason.id)).toBe(reason);
    (el.querySelectorAll('.tag-chip-remove')[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(draft().getAttribute('aria-describedby')).toBe(reason.id);
    (el.querySelectorAll('.tag-chip-remove')[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(draft().hasAttribute('aria-describedby')).toBeFalse();
    expect(el.querySelector('.tag-add')?.hasAttribute('aria-describedby')).toBeFalse();
  });

  it('gives each form its own reason id', () => {
    open({ tags: tagsOf(21) });
    const first = draft().getAttribute('aria-describedby');
    // The language list is already fetched, so the second form makes no request.
    const other = TestBed.createComponent(CollectionMetadataComponent);
    other.componentRef.setInput('collectionId', 'c1');
    other.componentRef.setInput('rowId', 'r1');
    other.detectChanges();
    const second = (other.nativeElement as HTMLElement)
      .querySelector('input[name=tagDraft]')!
      .getAttribute('aria-describedby');
    other.destroy();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
  });

  // ---- Sizes, laid out at a set width and pointer (MtgEngine#121) -------------------------
  // Karma's window and pointer differ from machine to machine (CI's headless Chrome reports no
  // hover), so the form is copied into a frame of the width under test, and the `(hover: none)`
  // rules are applied or dropped (setPointer) to stand for a finger or a mouse.

  const frames: StyledFrame[] = [];
  afterEach(() => frames.splice(0).forEach((f) => f.frame.remove()));

  async function heights(width: number, kind: 'mouse' | 'touch'): Promise<Map<string, number>> {
    open({ tags: ['Trade'] });
    const f = await styledFrame(width, 900);
    frames.push(f);
    setPointer(f, kind);
    f.doc.body.innerHTML = el.outerHTML;
    const tall = new Map<string, number>();
    for (const s of [
      '.cm-finish .asm-btn',
      '.cm-language .asm-btn',
      '.cm-condition .asm-btn',
      'input[name=purchasePrice]',
      'input[name=tagDraft]',
      '.tag-add',
      '.tag-chip',
      '.tag-chip-remove',
      'button[type=submit]',
    ])
      tall.set(s, f.doc.querySelector(s)!.getBoundingClientRect().height);
    return tall;
  }

  it('sizes its controls 36 px with a mouse at desktop width', async () => {
    for (const [s, h] of await heights(1280, 'mouse')) expect(h).withContext(s).toBe(36);
  });

  it('sizes its controls 44 px on touch, even at desktop width', async () => {
    for (const [s, h] of await heights(1280, 'touch')) expect(h).withContext(s).toBe(44);
  });

  it('sizes its controls 44 px at phone width, even with a mouse', async () => {
    for (const [s, h] of await heights(375, 'mouse')) expect(h).withContext(s).toBe(44);
  });

  it('puts Finish, Language and Condition on one line where they fit', async () => {
    open();
    const f = await styledFrame(1280, 900);
    frames.push(f);
    f.doc.body.innerHTML = el.outerHTML;
    const box = (s: string) => f.doc.querySelector(s)!.getBoundingClientRect();
    expect(box('.cm-language').top).toBe(box('.cm-finish').top);
    expect(box('.cm-condition').top).toBe(box('.cm-finish').top);
    expect(box('.cm-language').left - box('.cm-finish').right).toBe(16);
  });

  // ---- A tag typed but not added, when Save is pressed (MtgEngine#421) ---------------------
  describe('a typed tag on Save', () => {
    function typeOnly(text: string) {
      draft().value = text;
      draft().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('is added and saved with the others, and the field empties', () => {
      open({ tags: ['Trade'] });
      typeOnly('  Deck box  ');
      submit();
      expect(sent().tags).toEqual(['Trade', 'Deck box']);
      expect(chips()).toEqual(['Trade', 'Deck box']);
      expect(draft().value).toBe('');
      expect(message()).toBe('');
    });

    for (const [why, stored, typed, said] of [
      ['already a tag', ['Trade'], 'TRADE', '“TRADE” is already a tag.'],
      ['over 64 characters', ['Trade'], 'x'.repeat(65), 'A tag can be up to 64 characters.'],
      ['over the limit', tagsOf(19), 'one, two', 'A card can have up to 20 tags.'],
      ['partly refused', ['Trade'], 'Deck box, trade', '“trade” is already a tag.'],
    ] as const)
      it(`is kept, with the reason and no request, when it is ${why}`, () => {
        open({ tags: [...stored] });
        typeOnly(typed);
        submit();
        expect(api.update).not.toHaveBeenCalled();
        expect(draft().value).toBe(typed);
        expect(message()).toBe(said);
        expect(chips()).toEqual([...stored]);
        expect(document.activeElement).toBe(draft());
      });
  });

  // ---- Where a save's outcome shows, and what a retry sends (MtgEngine#422) ---------------
  describe('save feedback', () => {
    const unavailable = () =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: { detail: 'The service is unavailable. Try again shortly.' },
          }),
      );
    const saveError = () => el.querySelector('.cm-save-error') as HTMLElement | null;
    function priceTo(value: string) {
      const price = el.querySelector<HTMLInputElement>('input[name=purchasePrice]')!;
      price.value = value;
      price.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('shows a failed save under Save, as an alert in the danger colour', () => {
      open();
      api.update.and.returnValue(unavailable());
      submit();
      const alert = saveError()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(alert.textContent).toContain('Card details were not saved.');
      expect(alert.textContent).toContain('The service is unavailable. Try again shortly.');
      expect(alert.textContent).toContain('Your changes are still here.');
      expect(save().nextElementSibling).toBe(alert);
      expect(getComputedStyle(alert).color).toBe('rgb(248, 113, 113)');
      expect(el.querySelectorAll('[role=alert]').length).toBe(1);
      // No Try again that reloads the stored values over the edits: Save is the retry.
      expect(alert.querySelector('button')).toBeNull();
      expect(el.querySelector('form')).not.toBeNull();
    });

    it('still says the save failed when the failure carries no message', () => {
      open();
      api.update.and.returnValue(throwError(() => new Error('offline')));
      submit();
      expect(saveError()?.textContent).toContain(
        'Card details were not saved. Something went wrong.',
      );
    });

    it('brings the failure into view under Save', async () => {
      open();
      const seen: Element[] = [];
      spyOn(Element.prototype, 'scrollIntoView').and.callFake(function (
        this: Element,
        arg?: boolean | ScrollIntoViewOptions,
      ) {
        expect(arg).toEqual({ block: 'nearest' });
        seen.push(this);
      });
      api.update.and.returnValue(unavailable());
      submit();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(seen).toEqual([saveError()!]);
    });

    it('keeps the edits after a failed save, and Save sends them again without a reload', async () => {
      open();
      await fixture.whenStable();
      priceTo('9.87');
      el.querySelector<HTMLButtonElement>('.cm-condition .asm-btn')!.click();
      fixture.detectChanges();
      document
        .querySelectorAll<HTMLButtonElement>('[role=option]')
        .forEach((o) => o.textContent?.trim() === 'Heavily played' && o.click());
      fixture.detectChanges();
      api.update.and.returnValue(unavailable());
      submit();
      expect(el.querySelector<HTMLInputElement>('input[name=purchasePrice]')!.value).toBe('9.87');
      api.update.and.returnValue(of(undefined));
      submit();
      expect(api.update).toHaveBeenCalledTimes(2);
      expect(sent().purchasePrice).toBe(9.87);
      expect(sent().condition).toBe('HP');
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(saveError()).toBeNull();
      expect(el.querySelector('.cm-save-notice')?.textContent?.trim()).toBe('Card details saved.');
    });

    for (const [what, change] of [
      [
        'the price',
        () => {
          // As the browser sends it: the event bubbles to the form.
          const price = el.querySelector<HTMLInputElement>('input[name=purchasePrice]')!;
          price.value = '2';
          price.dispatchEvent(new Event('input', { bubbles: true }));
          fixture.detectChanges();
        },
      ],
      [
        'a dropdown',
        () => {
          el.querySelector<HTMLButtonElement>('.cm-condition .asm-btn')!.click();
          fixture.detectChanges();
          Array.from(document.querySelectorAll<HTMLElement>('[role=option]'))
            .find((o) => o.textContent?.trim() === 'Damaged')!
            .click();
          fixture.detectChanges();
        },
      ],
      [
        'the tags',
        () => {
          type('ramp');
        },
      ],
    ] as const)
      it(`drops the save failure when ${what} changes`, async () => {
        open();
        await fixture.whenStable();
        api.update.and.returnValue(unavailable());
        submit();
        expect(saveError()).not.toBeNull();
        change();
        expect(saveError()).toBeNull();
      });

    it('marks the tag field for a tag it refused, until the field changes', () => {
      open({ tags: ['ramp'] });
      type('ramp');
      expect(draft().getAttribute('aria-invalid')).toBe('true');
      const said = el.querySelector('.tag-message')!;
      expect(draft().getAttribute('aria-describedby')).toContain(said.id);
      expect(said.querySelector('i.bi-exclamation-circle')).not.toBeNull();

      draft().value = 'r';
      draft().dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(message()).toBe('');
      expect(draft().getAttribute('aria-invalid')).toBeNull();
    });

    it('announces a saved form under Save through a status that is always there', () => {
      open();
      const status = el.querySelector('.cm-save-row [role=status]') as HTMLElement;
      expect(status.textContent?.trim()).toBe('');
      submit();
      expect(el.querySelector('.cm-save-row [role=status]')).toBe(status);
      expect(status.textContent?.trim()).toBe('Card details saved.');
    });

    it('brings the saved notice into view under Save', async () => {
      open();
      const seen: Element[] = [];
      spyOn(Element.prototype, 'scrollIntoView').and.callFake(function (
        this: Element,
        arg?: boolean | ScrollIntoViewOptions,
      ) {
        expect(arg).toEqual({ block: 'nearest' });
        seen.push(this);
      });
      submit();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(seen).toEqual([el.querySelector('.cm-save-notice')!]);
    });

    it('still offers Try again for a failed load, which reloads', () => {
      api.get.and.returnValue(unavailable());
      fixture = TestBed.createComponent(CollectionMetadataComponent);
      fixture.componentRef.setInput('collectionId', 'c1');
      fixture.componentRef.setInput('rowId', 'r1');
      fixture.detectChanges();
      el = fixture.nativeElement;
      const alert = el.querySelector('app-load-error') as HTMLElement;
      expect(alert.textContent).toContain("Card details didn't load");
      expect(alert.textContent).toContain('The service is unavailable. Try again shortly.');
      expect(el.querySelector('form')).toBeNull();
      api.get.and.returnValue(
        of({ language: 'en', condition: null, purchasePrice: null, currency: null, tags: [] }),
      );
      alert.querySelector('button')!.click();
      fixture.detectChanges();
      http.expectOne('/api/collections/languages').flush([]);
      fixture.detectChanges();
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(el.querySelector('form')).not.toBeNull();
      expect(el.querySelector('app-load-error')).toBeNull();
    });
  });

  // ---- An invalid price or currency says why, beside the field (MtgEngine#455) ------------
  describe('invalid purchase details', () => {
    const price = () => el.querySelector<HTMLInputElement>('input[name=purchasePrice]')!;
    const currency = () => el.querySelector<HTMLInputElement>('input[name=currency]')!;
    function enter(input: HTMLInputElement, value: string) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    const describedBy = (input: HTMLElement) =>
      document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent?.trim();

    it('labels each purchase field by its own id', () => {
      open();
      for (const [input, text] of [
        [price(), 'Purchase price'],
        [currency(), 'Currency'],
      ] as const) {
        expect(input.id).not.toBe('');
        expect(document.getElementById(input.id)).toBe(input);
        expect(input.labels?.[0]?.textContent?.trim()).toBe(text);
      }
      expect(price().id).not.toBe(currency().id);
    });

    it('never leaves the check to the browser bubble', () => {
      open();
      expect(el.querySelector('form')!.noValidate).toBeTrue();
    });

    for (const value of ['-1', '21474836.48', '0.005'])
      it(`marks ${value} invalid, says the rule beside the field, and Save names it`, async () => {
        open();
        await fixture.whenStable();
        enter(price(), value);
        expect(price().getAttribute('aria-invalid')).toBe('true');
        expect(describedBy(price())).toBe(
          'Enter an amount from 0 to 21,474,836.47 with at most 2 decimals.',
        );
        expect(getComputedStyle(price()).borderTopColor).toBe('rgb(248, 113, 113)');
        expect(save().disabled).toBeTrue();
        expect(save().getAttribute('aria-describedby')).toBe(
          price().getAttribute('aria-describedby'),
        );
        fixture.componentInstance.save();
        expect(api.update).not.toHaveBeenCalled();
        enter(price(), '12.34');
        expect(price().hasAttribute('aria-invalid')).toBeFalse();
        expect(price().hasAttribute('aria-describedby')).toBeFalse();
        expect(el.querySelector('.cm-field-error')).toBeNull();
        expect(save().hasAttribute('aria-describedby')).toBeFalse();
        submit();
        expect(sent().purchasePrice).toBe(12.34);
      });

    it('keeps the danger edge through focus and restores the accent on correction', async () => {
      open();
      await fixture.whenStable();
      price().style.transition = 'none';
      enter(price(), '-1');
      const edge = getComputedStyle(price());
      expect(edge.borderTopColor).toBe('rgb(248, 113, 113)');
      price().focus();
      expect(edge.borderTopColor).toBe('rgb(248, 113, 113)');
      expect(edge.outlineColor).toBe('rgb(248, 113, 113)');
      expect(edge.outlineWidth).toBe('2px');
      expect(edge.outlineOffset).toBe('-2px');
      enter(price(), '12.34');
      expect(edge.borderTopColor).toBe('rgb(184, 0, 224)');
      expect(edge.outlineColor).toBe('rgb(184, 0, 224)');
    });

    it('marks a currency code that is not 3 letters, and Save names it', async () => {
      open({ purchasePrice: 5, currency: 'USD' });
      await fixture.whenStable();
      enter(currency(), 'US');
      expect(currency().getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(currency())).toBe('Enter a 3-letter currency code, such as USD.');
      expect(save().disabled).toBeTrue();
      expect(save().getAttribute('aria-describedby')).toBe(
        currency().getAttribute('aria-describedby'),
      );
      enter(currency(), 'EUR');
      expect(currency().hasAttribute('aria-invalid')).toBeFalse();
      expect(save().disabled).toBeFalse();
    });

    it('clears a price error when another finish loads', async () => {
      open();
      await fixture.whenStable();
      enter(price(), '-1');
      fixture.componentInstance.selectFinish('foil');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(price().value).toBe('');
      expect(price().hasAttribute('aria-invalid')).toBeFalse();
      expect(el.querySelector('.cm-field-error')).toBeNull();
      expect(save().disabled).toBeFalse();
    });
  });

  // ---- One control system for every field (MtgEngine#425) ---------------------------------
  describe('control tokens', () => {
    const rgb = (c: string) => c.match(/\d+/g)!.slice(0, 3).map(Number);
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    async function laidOut(width: number) {
      open({ tags: ['Trade'] });
      fixture.componentRef.setInput('canFile', true);
      fixture.detectChanges();
      http.match(() => true).forEach((r) => r.flush([]));
      fixture.detectChanges();
      const f = await styledFrame(width, 1200);
      frames.push(f);
      setPointer(f, 'mouse');
      f.doc.body.innerHTML = el.outerHTML;
      return (s: string) => f.win.getComputedStyle(f.doc.querySelector(s)!);
    }
    const controls = [
      '.cm-finish .asm-btn',
      '.cm-language .asm-btn',
      '.cm-condition .asm-btn',
      'app-location-select .place',
      'input[name=purchasePrice]',
      'input[name=currency]',
      'input[name=tagDraft]',
      '.tag-add',
    ];

    for (const [width, size] of [
      [1280, '13px'],
      [375, '14px'],
    ] as const)
      it(`draws one surface, a 3:1 edge and phone-safe field text at ${width}`, async () => {
        const style = await laidOut(width);
        for (const s of controls) {
          const c = style(s);
          expect(c.backgroundColor).withContext(s).toBe('rgb(27, 27, 31)');
          expect(c.borderTopColor).withContext(s).toBe(style('.cm-finish .asm-btn').borderTopColor);
          expect(contrast(c.borderTopColor, c.backgroundColor)).withContext(s).toBeGreaterThan(3);
          expect(c.borderTopLeftRadius).withContext(s).toBe('8px');
          expect(c.fontWeight).withContext(s).toBe('600');
          const field = s !== '.tag-add' && width === 375;
          expect(c.fontSize)
            .withContext(s)
            .toBe(field ? '16px' : size);
        }
        expect(style('app-location-select .place').paddingLeft).toBe(
          style('.cm-condition .asm-btn').paddingLeft,
        );
        expect(style('app-location-select .place').columnGap).toBe(
          style('.cm-condition .asm-btn').columnGap,
        );
        expect(style('app-location-select .bi-chevron-down').fontSize).toBe(
          style('.cm-condition .asm-chev').fontSize,
        );
      });

    it('makes Save the accent primary', async () => {
      const style = await laidOut(1280);
      expect(style('.cm-save').backgroundColor).toBe('rgb(184, 0, 224)');
      expect(style('.cm-save').color).toBe('rgb(255, 255, 255)');
    });

    it('keeps its gaps on the 4/8 scale', async () => {
      const style = await laidOut(1280);
      expect(style('.cm-field').rowGap).toBe('8px');
      expect(style('.tag-chips').columnGap).toBe('8px');
      expect(style('.tag-chip-name').paddingLeft).toBe('12px');
    });
  });
});

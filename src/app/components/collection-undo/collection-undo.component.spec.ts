import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { CollectionUndoComponent } from './collection-undo.component';

/**
 * The undo banner's Undo button (MtgEngine#418): it read "UNDO" in the old caps-and-tracking
 * style beside sentence-case buttons everywhere else. It is the shared button now.
 */
describe('CollectionUndoComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sets the banner’s Undo in the control label type, not the old caps', () => {
    TestBed.configureTestingModule({
      imports: [CollectionUndoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({
          initialState: { auth: { username: 'ana' }, collection: {}, deck: {} },
        }),
      ],
    });
    TestBed.inject(CollectionUndoService).show({
      token: 't',
      expires: Date.now() + 60_000,
      collections: ['c'],
      kind: 'remove',
      owner: 'ana',
    });
    const fixture = TestBed.createComponent(CollectionUndoComponent);
    fixture.detectChanges();
    const undo = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '.collection-undo-banner button',
    )!;
    const style = getComputedStyle(undo);
    const root = getComputedStyle(document.documentElement);
    expect(undo.textContent!.trim()).toBe('Undo');
    expect(style.textTransform).toBe('none');
    expect(style.letterSpacing).toBe('normal');
    expect(style.fontWeight).toBe(root.getPropertyValue('--ctl-font-weight').trim());
    expect(style.fontSize).toBe(root.getPropertyValue('--ctl-font-size').trim());
    expect(style.minHeight).toBe(root.getPropertyValue('--ctl-h').trim());
  });
});

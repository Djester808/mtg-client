import { CommonModule } from '@angular/common';
import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  Input,
  inject,
  DestroyRef,
  OnInit,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CollectionUndoOffer, CollectionUndoService } from '../../services/collection-undo.service';
import { selectUsername } from '../../store/auth/auth.selectors';
import { selectActiveCollection } from '../../store/collection/collection.selectors';
import { selectActiveDeck } from '../../store/deck/deck.selectors';
import { CollectionActions } from '../../store/collection/collection.actions';
import { DeckActions } from '../../store/deck/deck.actions';
@Component({
  selector: 'app-collection-undo',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './collection-undo.component.html',
  styleUrls: ['./collection-undo.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionUndoComponent implements OnInit {
  /** Inside a modal, the shell still handles refreshes for both copies of the banner. */
  @Input() localBanner = false;
  @Input() collectionId: string | null = null;
  readonly undo = inject(CollectionUndoService);
  private readonly store = inject(Store);
  private readonly destroy = inject(DestroyRef);
  readonly username = this.store.selectSignal(selectUsername);
  private readonly collection = this.store.selectSignal(selectActiveCollection);
  private readonly deck = this.store.selectSignal(selectActiveDeck);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly cdr = inject(ChangeDetectorRef);

  /**
   * Undoes the offer. When the keyboard was on Undo, the button is about to vanish, so focus
   * goes to the page's marked control (Select mode's Done), else to the message saying what
   * was undone, never to the document body.
   */
  revert(change: CollectionUndoOffer, button: HTMLElement): void {
    const keyboard = document.activeElement === button;
    this.undo.undo(change, (undone) => {
      if (!undone || !keyboard) return;
      const target = document.querySelector<HTMLElement>('[data-undo-focus]:not(:disabled)');
      if (target) return target.focus({ preventScroll: true });
      this.cdr.detectChanges();
      // The undone message is always drawn here: announce() set it before this callback ran.
      this.host.querySelector<HTMLElement>('.collection-undo-banner.is-notice')!.focus();
    });
  }

  ngOnInit(): void {
    if (this.collectionId || this.localBanner) return;
    this.undo.completed.pipe(takeUntilDestroyed(this.destroy)).subscribe((ids) => {
      if (ids.includes(this.collection()?.id ?? ''))
        this.store.dispatch(CollectionActions.refreshCollection({ id: this.collection()!.id }));
      if (ids.includes(this.deck()?.id ?? ''))
        this.store.dispatch(DeckActions.refreshDeck({ id: this.deck()!.id }));
      this.store.dispatch(CollectionActions.loadCollections());
      this.store.dispatch(DeckActions.loadDecks());
    });
  }
}

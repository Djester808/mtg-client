import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  signal,
  SimpleChanges,
} from '@angular/core';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  BulkEditAction,
  CollectionMetadataApiService,
} from '../../services/collection-metadata-api.service';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { storedAuth } from '../../services/auth-storage';
import { describeHttpError } from '../../utils/http-error.utils';
import { CollectionCardDto, CollectionCardsChangedDto } from '../../models/collection.models';
import { BinderChoices } from '../collection-filters/binder-choices';

/**
 * Where focus goes when the dialog closes: back to Edit…, or to Done once an edit emptied the
 * selection and disabled Edit…. Edit… comes first in the bar, so it wins while it is enabled.
 */
const RETURN_FOCUS = '.select-edit-btn:not(:disabled), .select-done';

@Component({
  selector: 'app-collection-bulk-tools',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogFocusDirective],
  providers: [BinderChoices],
  hostDirectives: [ToBodyDirective],
  templateUrl: './collection-bulk-tools.component.html',
  styleUrls: ['./collection-bulk-tools.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionBulkToolsComponent implements OnChanges, OnDestroy {
  @Input() open = false;
  @Input({ required: true }) collectionId = '';
  @Input() selectedIds: ReadonlySet<string> = new Set();
  @Input() cards: CollectionCardDto[] = [];
  @Output() readonly applied = new EventEmitter<void>();
  @Output() readonly closed = new EventEmitter<void>();
  /** What an edit changed, to apply in place; null when the page must be fetched again. */
  @Output() readonly changed = new EventEmitter<CollectionCardsChangedDto | null>();
  readonly busy = signal(false);
  readonly error = signal('');
  action: BulkEditAction = 'tag';
  readonly tabs = [
    { id: 'tag', label: 'Add tag' },
    { id: 'untag', label: 'Remove tag' },
    { id: 'condition', label: 'Set condition' },
    { id: 'remove', label: 'Remove' },
  ] as const;
  readonly choices = inject(BinderChoices);
  private readonly undo = inject(CollectionUndoService);
  selectedTags: string[] = [];
  tag = '';
  condition = 'NM';
  readonly returnTo = RETURN_FOCUS;
  constructor(private api: CollectionMetadataApiService) {}
  ngOnChanges(changes: SimpleChanges) {
    if (!this.open) {
      if (changes['open']) this.choices.close();
      return;
    }
    if (changes['open']) {
      this.condition = 'NM';
      this.choose('tag');
    }
    // The parent updates selection in place. Rebuild from the visible rows on every opening.
    const tags = new Map<string, string>();
    for (const card of this.cards) {
      if (!this.selectedIds.has(card.id)) continue;
      for (const label of [
        ...(card.tags ?? []),
        ...Object.values(card.finishData ?? {}).flatMap((f) => f.tags ?? []),
      ]) {
        const key = label.toLowerCase();
        if (!tags.has(key)) tags.set(key, label);
      }
    }
    this.selectedTags = [...tags.values()].sort();
  }

  choose(action: BulkEditAction) {
    this.tag = '';
    this.error.set('');
    this.action = action;
    if (action === 'tag') this.choices.open(this.collectionId, '');
    else this.choices.close();
  }

  tabKey(event: KeyboardEvent, index: number) {
    const last = this.tabs.length - 1;
    const next: Record<string, number> = {
      Home: 0,
      End: last,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
    };
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    if (target === index) return;
    this.choose(this.tabs[target].id);
    const group = (event.currentTarget as HTMLElement).parentElement!;
    (group.children[target] as HTMLButtonElement).focus();
  }

  /** Escape closes the dialog and is spent here, so the page under it keeps Select mode. */
  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: KeyboardEvent) {
    if (!this.open) return;
    event.preventDefault();
    this.cancel();
  }

  cancel() {
    if (this.busy()) return;
    this.error.set('');
    this.closed.emit();
  }

  /** Only tag actions need a tag; reading validity from the form goes stale under OnPush. */
  get canApply(): boolean {
    if (!this.selectedIds.size || this.selectedIds.size > 500) return false;
    if (this.action === 'untag') return this.selectedTags.includes(this.tag);
    return this.action !== 'tag' || (this.tag.trim().length > 0 && this.tag.length <= 64);
  }

  /** The submit button names the edit, and for Remove how many cards go. */
  get actionLabel(): string {
    if (this.action === 'remove') return 'Remove ' + cards(this.selectedIds.size);
    return this.tabs.find((t) => t.id === this.action)!.label;
  }

  private get usesTag(): boolean {
    return this.action === 'tag' || this.action === 'untag';
  }

  /** What the undo banner says the edit did. */
  private describe(affected: number): string {
    const n = cards(affected);
    switch (this.action) {
      case 'tag':
        return `Added tag “${this.tag}” to ${n}`;
      case 'untag':
        return `Removed tag “${this.tag}” from ${n}`;
      case 'condition':
        return `Set ${n} to ${this.condition || 'Unspecified'}`;
      default:
        return `Removed ${n}`;
    }
  }

  apply() {
    if (this.busy() || !this.canApply) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .bulk(
        this.collectionId,
        [...this.selectedIds],
        this.action,
        this.usesTag ? this.tag : null,
        this.action === 'condition' ? this.condition || null : null,
      )
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          // The page's one undo banner offers it (MtgEngine#441), as for a move.
          this.undo.show({
            token: result.undoToken,
            expires: Date.parse(result.expiresAt),
            collections: [this.collectionId],
            kind: this.action === 'remove' ? 'remove' : 'edit',
            owner: storedAuth('auth_username') ?? '',
            label: this.describe(result.affected),
            undoneLabel: 'Bulk edit undone.',
          });
          this.changed.emit(result.changes ?? null);
          this.applied.emit();
          this.closed.emit();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(describeHttpError(e, 'The bulk edit could not be applied.'));
        },
      });
  }
  ngOnDestroy() {
    this.choices.close();
  }
}

function cards(n: number): string {
  return `${n} ${n === 1 ? 'card' : 'cards'}`;
}

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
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
import { describeHttpError } from '../../utils/http-error.utils';
import { CollectionCardDto, CollectionCardsChangedDto } from '../../models/collection.models';
import { BinderChoices } from '../collection-filters/binder-choices';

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
  readonly notice = signal('');
  readonly undoToken = signal<string | null>(null);
  action: BulkEditAction = 'tag';
  readonly tabs = [
    { id: 'tag', label: 'Add tag' },
    { id: 'untag', label: 'Remove tag' },
    { id: 'condition', label: 'Set condition' },
    { id: 'remove', label: 'Remove' },
  ] as const;
  readonly choices = inject(BinderChoices);
  selectedTags: string[] = [];
  tag = '';
  condition = 'NM';
  private timer: ReturnType<typeof setTimeout> | undefined;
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
  private get usesTag(): boolean {
    return this.action === 'tag' || this.action === 'untag';
  }
  apply() {
    if (this.busy() || !this.canApply) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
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
          const verb = this.action === 'remove' ? 'Removed' : 'Updated';
          this.notice.set(
            `${verb} ${result.affected} ${result.affected === 1 ? 'card' : 'cards'}.`,
          );
          this.undoToken.set(result.undoToken);
          clearTimeout(this.timer);
          this.timer = setTimeout(
            () => this.undoToken.set(null),
            Math.max(0, Date.parse(result.expiresAt) - Date.now()),
          );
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
  undo() {
    const token = this.undoToken();
    if (!token || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.undo(token).subscribe({
      next: () => {
        this.busy.set(false);
        this.undoToken.set(null);
        this.notice.set('Bulk edit undone.');
        this.changed.emit(null);
      },
      error: (e) => {
        this.busy.set(false);
        this.undoToken.set(null);
        this.error.set(describeHttpError(e, 'Undo could not be completed safely.'));
      },
    });
  }
  ngOnDestroy() {
    this.choices.close();
    clearTimeout(this.timer);
  }
}

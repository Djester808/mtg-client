import { Subscription } from 'rxjs';
import { CommandersApiService } from '../../services/commanders-api.service';
import { SearchInputComponent } from '../../components/search-input/search-input.component';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { loadFailure } from '../../utils/http-error.utils';
import {
  afterNextRender,
  ElementRef,
  Injector,
  SimpleChanges,
  inject,
  ChangeDetectorRef,
  OnChanges,
  OnDestroy,
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DeckDetailDto } from '../../services/deck-api.service';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { DeckCommanders } from '../deck-commanders';
import { COMMANDER_PROBLEMS } from '../deck-legality.service';

@Component({
  selector: 'app-secondary-commander',
  standalone: true,
  imports: [
    CommonModule,
    TileArtComponent,
    ManaCostComponent,
    SearchInputComponent,
    LoadErrorComponent,
    NeedsConnectionDirective,
  ],
  template: `
    <div #panel class="label">Second commander</div>
    @if (incompatible) {
      <p class="problem" role="status">{{ incompatibleText }}</p>
    }
    @if (offline()) {
      <p role="status">Connect to search for a partner.</p>
    } @else {
      @if (card && !changing) {
        <button
          class="partner-row"
          type="button"
          (click)="details.emit(card)"
          title="View card details"
        >
          @if (card.cardDetails; as info) {
            <ng-container *ngTemplateOutlet="summary; context: { $implicit: info }" />
          } @else {
            View card details
          }
        </button>
        <div class="actions">
          <button type="button" class="change" (click)="change()">Change</button>
          <button type="button" (click)="selected.emit(null)">Remove</button>
        </div>
      } @else {
        @if (canPair) {
          <app-search-input
            class="is-field"
            ariaLabel="Search partners"
            placeholder="Search by name"
            [value]="query"
            (valueChange)="type($event)"
            (debouncedChange)="load()"
          />
          @if (partners.length) {
            <div class="partner-list">
              @for (partner of partners | slice: 0 : limit; track partner.oracleId) {
                <button
                  class="partner-row"
                  type="button"
                  [offButFocusable]="saving"
                  appNeedsConnection
                  (click)="pick(partner)"
                >
                  <ng-container
                    *ngTemplateOutlet="
                      summary;
                      context: { $implicit: partner, inDeck: main.has(partner.oracleId) }
                    "
                  />
                </button>
              }
            </div>
          } @else if (!loading && !failure) {
            <p role="status">No partners found. Try another name.</p>
          }
        } @else if (canPair === false) {
          <p role="status">
            {{
              deck.format === 'brawl'
                ? 'Brawl allows only one commander.'
                : 'This commander can’t pair with another card.'
            }}
          </p>
        } @else if (!deck.commanderOracleId) {
          <p>Choose a commander first.</p>
        }
        @if (saving) {
          <p role="status">Adding partner…</p>
        }
        @if (failure) {
          <app-load-error
            inline
            heading="Partners didn’t load"
            [message]="failure.message"
            [busy]="loading"
            [focusTarget]="panel.parentElement"
            focusNew="input, .partner-row, [role=status]"
            (action)="load()"
          />
        } @else if (loading) {
          <div role="status">
            <span class="sr-only">Loading partners?</span>
            @if (canPair === undefined) {
              <div class="field-placeholder"></div>
            }
            @for (row of [1, 2, 3, 4, 5, 6, 7, 8]; track row) {
              <div class="placeholder" aria-hidden="true"><span></span></div>
            }
          </div>
        } @else if (more || partners.length > limit) {
          <button type="button" class="load-more-btn" (click)="showMore()">Show more</button>
        }
      }
    }
    <ng-template #summary let-info let-inDeck="inDeck">
      <app-tile-art
        [lazy]="true"
        [src]="info.imageUriArtCrop || info.imageUriSmall || info.imageUriNormal || null"
        ><i class="bi bi-image" aria-hidden="true"></i
      ></app-tile-art>
      <span class="copy"
        ><strong class="partner-name">{{ info.name }}</strong>
        <span class="meta"
          >{{ info.subtypes?.includes('Background') ? 'Background' : info.cardTypes?.join(' ') }}
          <app-mana-cost [cost]="'{' + (info.colorIdentity?.join('}{') || 'C') + '}'" />
          @if (inDeck) {
            <span>In deck</span>
          }
        </span></span
      >
    </ng-template>
  `,
  styleUrls: ['./secondary-commander.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecondaryCommanderComponent implements OnChanges, OnDestroy {
  private readonly api = inject(CommandersApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly offline = inject(OfflineNoticeService).offline;
  @Input() active = true;
  @Input() saving = false;
  @Output() picked = new EventEmitter<CardDto>();
  private request?: Subscription;
  private key = '';
  canPair?: boolean;
  query = '';
  partners: CardDto[] = [];
  more = false;
  loading = false;
  failure: { message: string } | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly phone = inject(BreakpointsService).isPhone;
  private focusAfterLoad = 0;
  private buffered: CardDto[] = [];
  private visible = 8;
  get limit() {
    return this.phone() ? this.partners.length : this.visible;
  }
  changing = false;
  main = new Set<string>();
  card?: CollectionCardDto;
  private focus(selector: string) {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(selector)
          ?.focus({ preventScroll: true }),
      { injector: this.injector },
    );
  }
  change() {
    this.changing = true;
    this.focus('input');
  }
  pick(partner: CardDto) {
    if (partner.oracleId === this.card?.oracleId) {
      this.changing = false;
      this.focus('.change');
    } else this.picked.emit(partner);
  }
  showMore() {
    const previous = Math.min(this.limit, this.partners.length);
    this.visible += 8;
    if (previous === this.partners.length) {
      this.focusAfterLoad = previous;
      this.load();
    } else this.focus('.partner-list button:nth-child(' + (previous + 1) + ')');
  }
  ngOnChanges(changes: SimpleChanges) {
    if (changes['deck']) {
      const previous = this.card;
      this.card = this.deck.cards.find(
        (row) =>
          row.oracleId === this.deck.secondaryCommanderOracleId && (row.board ?? 'main') === 'main',
      );
      this.main = new Set(DeckCommanders.candidates(this.deck).map((row) => row.oracleId));
      if (this.partners.length) this.orderPartners();
      if (previous?.oracleId !== this.card?.oracleId) {
        this.changing = false;
        if (this.key && this.active && this.host.nativeElement.contains(document.activeElement))
          this.focus(this.card ? '.change' : 'input');
      }
    }
    const { commanderOracleId, format } = this.deck;
    const key = this.active && commanderOracleId && format ? format + commanderOracleId : '';
    if (this.key === key) return;
    this.key = key;
    this.changing = false;
    this.canPair = undefined;
    this.type('');
    this.loading = false;
    if (key) this.load();
  }

  ngOnDestroy() {
    this.request?.unsubscribe();
  }

  type(value: string) {
    this.request?.unsubscribe();
    this.query = value;
    this.visible = 8;
    this.partners = [];
    this.buffered = [];
    this.focusAfterLoad = 0;
    this.more = false;
    this.failure = null;
    this.loading = true;
  }

  private orderPartners() {
    const primary = this.deck.cards.find(
      (row) => row.oracleId === this.deck.commanderOracleId,
    )?.cardDetails;
    const named = primary?.oracleText
      ?.match(/^Partner with ([^(\n]+)/im)?.[1]
      .trim()
      .replace(/\.$/, '');
    const rank = (card: CardDto) =>
      named && card.name.split(' // ')[0] === named ? 0 : this.main.has(card.oracleId) ? 1 : 2;
    this.partners = [...this.buffered].sort((a, b) => rank(a) - rank(b));
  }

  load() {
    if (!this.key) return;
    this.request?.unsubscribe();
    this.loading = true;
    const { commanderOracleId, format } = this.deck;
    this.request = this.api
      .partners(commanderOracleId!, format!, this.query, this.buffered.length)
      .subscribe({
        next: (page) => {
          this.loading = false;
          this.failure = null;
          this.canPair = page.canPair;
          const previous = this.focusAfterLoad;
          this.buffered.push(...page.cards);
          this.more = page.cards.length > 0 && this.buffered.length < page.total;
          // The API alone decides legality. Finish reading a possible in-deck match
          // before displaying the list so a later page cannot reorder it under focus.
          if (
            this.more &&
            [...this.main].some((id) => !this.buffered.some((p) => p.oracleId === id))
          ) {
            this.load();
            return;
          }
          this.orderPartners();
          this.focusAfterLoad = 0;
          if (previous) this.focus('.partner-list button:nth-child(' + (previous + 1) + ')');
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.loading = false;
          this.failure = loadFailure(err);
          this.cdr.markForCheck();
        },
      });
  }

  @Input({ required: true }) deck!: DeckDetailDto;
  @Output() selected = new EventEmitter<string | null>();
  @Output() details = new EventEmitter<CollectionCardDto>();
  readonly incompatibleText = COMMANDER_PROBLEMS.IncompatiblePair;
  /** The server's verdict on the pair (CR 702.124), not a client re-check. */
  get incompatible(): boolean {
    return this.deck.legality?.issues.includes('IncompatiblePair') ?? false;
  }
}

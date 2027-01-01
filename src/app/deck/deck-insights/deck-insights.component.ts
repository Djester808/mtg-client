import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostBinding,
  inject,
  input,
  output,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { AsyncPipe, DecimalPipe } from '@angular/common';
import { shareReplay } from 'rxjs';
import { formatCount } from '../../utils/format-count';
import {
  ChartGroupDirective,
  ChartMarkDirective,
  chartLabels,
} from '../../components/collection-insights/chart-actions';
import {
  InsightCardsComponent,
  InsightMark,
  OpenCard,
} from '../../components/insight-cards/insight-cards.component';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { PieChartComponent } from '../../components/stats-chart/pie-chart.component';
import { SplitBarComponent } from '../../components/collection-insights/split-bar.component';
import { finishTotal } from '../../models/card-finishes';
import { collectionValuation } from '../../models/collection-valuation';
import { CardGridFilterService, CardGroupMode } from '../../services/card-grid-filter.service';
import { DeckCommanders } from '../deck-commanders';
import { deckSections } from '../deck-detail/deck-layout';
import { CollectionCardDto } from '../../models/card.models';
import { View } from '../../services/chart-views';
import { InsightChart, InsightPoint } from '../../services/collection-insights.service';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { DeckViewState } from '../deck-detail/deck-view-state';
import { DeckLegalityService } from '../deck-legality.service';
import { DeckStatsService } from '../deck-stats.service';
import { balanceCard, deckCards, deckChoice } from './deck-insights';
import { PanelWidthButtonComponent } from '../deck-insights-tabs/panel-width-button.component';

@Component({
  selector: 'app-deck-insights',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    DecimalPipe,
    InsightCardsComponent,
    TileArtComponent,
    ChartGroupDirective,
    ChartMarkDirective,
    PieChartComponent,
    SplitBarComponent,
    PanelWidthButtonComponent,
  ],
  templateUrl: './deck-insights.component.html',
  styleUrls: ['./deck-insights.component.scss'],
})
export class DeckInsightsComponent {
  @HostBinding('class.wide') get isWide() {
    return this.wide();
  }
  /** The drawer is drawn wide; `expanded` is what its button says. */
  readonly wide = input(false);
  readonly expanded = input(false);
  readonly widthToggle = output<void>();
  readonly deck = input.required<DeckDetailDto>();
  readonly selection = input.required<ReturnType<DeckViewState['insights']>>();
  readonly showPrices = input.required<boolean>();
  /** The board's "Group by". */
  readonly group = input.required<CardGroupMode>();
  readonly changed = output<void>();
  readonly opened = output<CollectionCardDto>();
  readonly showCards = output<void>();
  private readonly gridFilter = inject(CardGridFilterService);
  private readonly service = inject(DeckStatsService);
  private readonly legality = inject(DeckLegalityService);
  private readonly api = inject(DeckApiService);
  private readonly prefs = inject(PreferencesApiService);
  private readonly grid = viewChild.required(InsightCardsComponent);
  private readonly balance = viewChild.required<TemplateRef<{ $implicit: View }>>('balance');
  private readonly tokens = viewChild.required<TemplateRef<{ $implicit: View }>>('tokens');
  readonly stats = computed(() => this.service.getDeckStats(this.deck()));
  readonly size = computed(() => this.legality.deckSize(this.deck(), this.stats().total));
  readonly saved = computed(() => this.prefs.insightViews ?? {});
  private readonly grouping = computed(() => {
    const deck = this.deck();
    const main = deck.cards.filter((c) => (c.board ?? 'main') === 'main');
    const group = this.group();
    const mode = group === 'none' || group === 'name' ? 'type' : group;
    return {
      mode,
      sections: deckSections(this.gridFilter.cut(main, mode)),
      commander: main.some(
        (c) => DeckCommanders.isSelected(deck, c) && collectionValuation([c]).priced,
      ),
    };
  });
  readonly cards = computed(() =>
    deckCards(this.stats(), this.showPrices(), this.balance(), this.tokens(), this.grouping()),
  );
  // A color once chosen keeps its row, so undoing it never takes the row from under the focus.
  private readonly chosenColors = new Set<string>();
  readonly colors = computed(() => {
    for (const code of this.selection().filters.colors) this.chosenColors.add(code);
    return balanceCard(this.stats(), this.chosenColors);
  });
  private readonly pictures = new Map<string, ReturnType<DeckApiService['getCardByName']>>();
  readonly tokenRows = computed(() =>
    this.stats().tokensNeeded.map((t) => {
      if (!this.pictures.has(t.tokenName))
        this.pictures.set(
          t.tokenName,
          this.api.getCardByName(t.tokenName).pipe(shareReplay({ bufferSize: 1, refCount: true })),
        );
      return { ...t, picture: this.pictures.get(t.tokenName)! };
    }),
  );
  readonly chosen = computed(() => {
    const f = this.selection().filters;
    return (section: InsightChart, point: InsightPoint) => deckChoice(f, section, point)?.active;
  });
  readonly actions = computed(() => ({
    chosen: this.chosen(),
    skipEmpty: true,
    choose: (section: InsightChart, point: InsightPoint) => this.choose({ section, point }),
    lookup: () => {},
  }));
  readonly label = computed(() => {
    const f = this.selection().filters;
    return chartLabels(f);
  });
  readonly result = computed(() => {
    const { shown, commanders } = this.selection();
    const n = shown.reduce((sum, c) => sum + finishTotal(c), 0);
    return (
      formatCount(n) +
      (n === 1 ? ' card' : ' cards') +
      (commanders === 2 ? ' and both commanders' : commanders ? ' and the commander' : '')
    );
  });
  private last?: HTMLElement;
  choose({ section, point }: InsightMark) {
    const choice = deckChoice(this.selection().filters, section, point);
    if (!choice) return;
    this.last = document.activeElement as HTMLElement;
    choice.toggle();
    this.changed.emit();
  }
  clear(fallback: HTMLElement) {
    const f = this.selection().filters;
    f.cmc = null;
    f.types.clear();
    f.rarities.clear();
    f.colors.forEach((c) => f.toggleColor(c));
    f.colorMode = 'includes';
    this.changed.emit();
    (this.last?.isConnected ? this.last : fallback).focus({ preventScroll: true });
  }
  changeView({ key, view, article }: { key: string; view: View; article: HTMLElement }) {
    this.grid().transition(key, view, article);
    this.prefs.save({ insightViews: { [key]: view } });
  }
  open({ point }: OpenCard) {
    const card = this.deck().cards.find(
      (c) =>
        (c.board ?? 'main') === 'main' &&
        c.oracleId === point.oracleId &&
        (c.scryfallId ?? undefined) === point.scryfallId,
    );
    if (card) this.opened.emit(card);
  }
}

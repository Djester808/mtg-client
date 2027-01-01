import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DoCheck,
  TemplateRef,
  ElementRef,
  HostBinding,
  inject,
  Injector,
  input,
  output,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { motionReduced } from '../../shared/reorder-motion.directive';
import { View } from '../../services/chart-views';
import {
  insightRows,
  splitSegments,
  InsightChart,
  InsightPoint,
  TileModel,
} from '../../services/collection-insights.service';
import { ChartGroupDirective, MarkActions } from '../collection-insights/chart-actions';
import { insightPosition } from './insight-position';
import { ViewMenuComponent } from '../collection-insights/view-menu.component';
import { InsightTableComponent } from '../collection-insights/insight-table.component';
import { InsightLineComponent } from '../collection-insights/insight-line.component';
import { RetryHoldDirective } from '../load-error/retry-hold';
import { StatsChartComponent } from '../stats-chart/stats-chart.component';
import { PieChartComponent } from '../stats-chart/pie-chart.component';
import { SetTilesComponent } from '../collection-insights/set-tiles.component';
import { SplitBarComponent } from '../collection-insights/split-bar.component';
import { TopCardsComponent } from '../collection-insights/top-cards.component';
import { MoversListComponent } from '../collection-insights/movers-list.component';

export interface InsightCard {
  key: string;
  title: string;
  heading: string;
  views: readonly View[];
  sections: readonly InsightChart[];
  body?: TemplateRef<{ $implicit: View }>;
  /** Draw the Art view as one row per card, for a narrow panel. */
  artRows?: boolean;
  /** Draw the card's section as a map of tiles, with its bars and table. */
  tiles?: TileModel;
  /** One line under the card's sections, in every view. */
  note?: string;
}

export interface InsightMark {
  section: InsightChart;
  point: InsightPoint;
}

export interface OpenCard {
  point: InsightPoint;
  button: HTMLElement;
  title: string;
}

export interface Lookup {
  title: string;
  message: string;
  retry?: () => void;
}

function offered(card: InsightCard, saved: Record<string, string>): View {
  return card.views.find((view) => view === saved[card.key]) ?? card.views[0];
}

/**
 * The cards are items of the host's own layout, so the host is a wrapping flex row with a gap.
 * It or an ancestor is the size container named panel, and an ancestor with the panel's text
 * size is the size container named insights.
 */
@Component({
  selector: 'app-insight-cards',
  standalone: true,
  imports: [
    ChartGroupDirective,
    CommonModule,
    ViewMenuComponent,
    InsightTableComponent,
    InsightLineComponent,
    StatsChartComponent,
    PieChartComponent,
    SetTilesComponent,
    SplitBarComponent,
    TopCardsComponent,
    MoversListComponent,
    RetryHoldDirective,
  ],
  templateUrl: './insight-cards.component.html',
  styleUrls: ['./insight-cards.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InsightCardsComponent implements DoCheck {
  readonly cards = input.required<readonly InsightCard[]>();
  readonly compact = input(false);
  readonly saved = input<Record<string, string>>({});
  /**
   * True for a chosen mark, false for an available one, undefined for a mark that only previews.
   * Marks cache the answer: pass a new function when the choice changes, or read signals in it.
   */
  readonly chosen = input<(section: InsightChart, point: InsightPoint) => boolean | undefined>();
  /** See MarkActions.skipEmpty. */
  readonly skipEmpty = input(false);
  readonly lookup = input<Lookup>();
  readonly copies = input<number>();
  readonly setName = input<(code: string) => string>();
  readonly markChosen = output<InsightMark>();
  /** Call transition() with this before saving the choice. */
  readonly viewChanged = output<{ key: string; view: View; article: HTMLElement }>();
  readonly cardOpened = output<OpenCard>();

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly holdPosition = insightPosition();
  readonly actions = computed<MarkActions | undefined>(() => {
    const chosen = this.chosen();
    if (!chosen) return;
    return {
      chosen,
      skipEmpty: this.skipEmpty(),
      choose: (section, point) => this.markChosen.emit({ section, point }),
      lookup: (point, button, title) => this.cardOpened.emit({ point, button, title }),
    };
  });
  readonly prepared = computed(() => {
    const copies = this.copies();
    const setName = this.setName();
    return this.cards().map((card) => ({
      ...card,
      sections: card.sections.map((section) => ({
        ...section,
        segments: computed(() => splitSegments(section, copies)),
        rows: computed(() => insightRows(section, copies, setName)),
        // Each card adds to every type it has: only a sum above the cards shows one with two.
        twoTypes:
          section.title === 'Types' &&
          copies !== undefined &&
          section.points.reduce((sum, p) => sum + p.value, 0) > copies,
        selectedLabel: computed(
          () => section.slices?.find((p) => this.chosen()?.(section, p))?.label,
        ),
      })),
    }));
  });
  readonly visible = computed(() =>
    this.prepared().map((card) => ({
      ...card,
      view: offered(card, this.saved()),
    })),
  );
  @HostBinding('class.compact') get isCompact() {
    return this.compact();
  }
  @HostBinding('class.movers-art') get hasMoverArt() {
    return this.moversArt();
  }
  private readonly moversArt = computed(() =>
    this.visible().some(
      (c) => c.key === 'movers' && c.view === 'art' && c.sections[0].points.length,
    ),
  );
  private readonly setTiles = viewChild(SetTilesComponent);
  readonly tileReason = computed(() => {
    // Sets have their own limit; any other map lacks room when no drawing of it names every tile.
    if (this.cards().some((c) => c.tiles?.bars)) return 'Too many sets';
    const tiles = this.setTiles();
    return tiles?.layouts().length && tiles.selected() < 0 ? 'Too little room' : '';
  });

  current(card: InsightCard) {
    const choice = offered(card, this.saved());
    return choice === 'tiles' && this.tileReason() ? 'bars' : choice;
  }
  private previous?: Record<string, string>;
  ngDoCheck() {
    const before = this.previous;
    const saved = this.saved();
    this.previous = saved;
    if (!before || before === saved) return;
    const focus = document.activeElement;
    const article = focus?.closest('article');
    if (!article || !this.host.contains(article)) return;
    const card = this.cards().find((c) => c.key === article.getAttribute('data-section'));
    if (!card || card.views.length < 2 || offered(card, before) === offered(card, saved)) return;
    const trigger = article.querySelector<HTMLElement>('app-view-menu button')!;
    const label = focus!.getAttribute('aria-label');
    this.holdPosition(trigger, trigger.getBoundingClientRect().top, focus!, () => {
      const marks = article.querySelectorAll<HTMLElement>(
        '[tabindex]:not([inert] *):not(.pc-wrap *)',
      );
      return Array.from(marks).find((m) => label && m.ariaLabel === label) ?? trigger;
    });
  }
  /** Call before applying a local choice. Late preferences restore focus without a fade. */
  transition(key: string, view: View, article: HTMLElement) {
    const card = this.cards().find((c) => c.key === key)!;
    const changed = this.current(card) !== view;
    this.previous = undefined;
    if (!changed) return;
    afterNextRender(
      () => {
        article.querySelectorAll(':scope > :not(header, .lookup)').forEach((content) => {
          for (const a of content.getAnimations()) if (a.id === 'view-fade') a.cancel();
          if (!motionReduced(document))
            content.animate([{ opacity: 0 }, { opacity: 1 }], {
              id: 'view-fade',
              duration: 150,
              easing: 'ease-out',
            });
        });
      },
      { injector: this.injector },
    );
    const button = document.activeElement;
    if (button) this.holdPosition(button, button.getBoundingClientRect().top, button);
  }
}

import {
  Directive,
  afterNextRender,
  Injector,
  HostBinding,
  HostListener,
  ElementRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CardFilters } from '../../models/card-filters';
import { CARD_FINISHES } from '../../models/card-finishes';
import { InsightChart, InsightPoint } from '../../services/collection-insights.service';
import { COLOR_CHIPS } from '../filter-chips/filter-chip-sets';

export interface ChartActions {
  filters: CardFilters;
  changed: () => void;
  lookup: (point: InsightPoint, button: HTMLElement, title: string) => void;
}

export function selectedColor(f: CardFilters) {
  if (f.colors.size !== 1) return;
  return COLOR_CHIPS.find(
    (c) => f.colors.has(c.code) && (c.code === 'M' || c.code === 'C' || f.colorMode === 'exactly'),
  );
}

export function chartLabels(f: CardFilters, setName?: string) {
  const values = [
    ...COLOR_CHIPS.filter((c) => (c.code === 'C' || c.code === 'M') && f.colors.has(c.code)).map(
      (c) => c.title,
    ),
    COLOR_CHIPS.some((c) => c.code !== 'C' && c.code !== 'M' && f.colors.has(c.code)) &&
      f.colorLabel,
    ...f.types,
    ...Array.from(f.rarities, (r) => r.charAt(0).toUpperCase() + r.slice(1)),
    f.cmc && 'Mana value ' + f.cmc,
    setName,
    CARD_FINISHES.find((c) => c.value === f.finish)?.label,
  ].filter(Boolean);
  return values.length > 2 ? values.length + ' filters' : values.join(' \u00b7 ');
}

function clearColors(f: CardFilters) {
  f.colors.forEach((c) => f.toggleColor(c));
  f.colorMode = 'includes';
}

export function clearCharts(f: CardFilters) {
  clearColors(f);
  f.types.clear();
  f.rarities.clear();
  f.cmc = f.set = null;
  f.finish = '';
}

/** One color alone: the filter names exactly it, and choosing it again takes it away. */
export function colorChoice(f: CardFilters, code: string) {
  const active = selectedColor(f)?.code === code;
  return {
    active,
    toggle: () => {
      clearColors(f);
      if (!active) {
        f.colorMode = 'exactly';
        f.toggleColor(code);
      }
    },
  };
}

function choice(
  f: CardFilters,
  section: InsightChart,
  mark: InsightPoint & { setCode?: string; tail?: boolean },
) {
  const { label } = mark;
  if (label === 'Unknown' || mark.tail || (label === 'Other' && section.tailLabels)) return;
  const key = label.toLowerCase();
  switch (section.title) {
    case 'Colors': {
      const code = COLOR_CHIPS.find((c) => c.title === label)?.code;
      if (!code) return;
      const { active, toggle } = colorChoice(f, code);
      return { active, select: toggle };
    }
    case 'Types':
    case 'Rarity': {
      const types = section.title === 'Types';
      const value = types ? label : key;
      const values = types ? f.types : f.rarities;
      const active = values.has(value);
      return {
        active,
        select: () => {
          const clear = active && values.size === 1;
          values.clear();
          if (!clear) values.add(value);
        },
      };
    }
    case 'Mana curve':
      return { active: f.cmc === label, select: () => f.toggleCmc(label) };
    case 'Finish': {
      const finish = CARD_FINISHES.find((c) => c.label === label)!.value;
      return {
        active: f.finish === finish,
        select: () => (f.finish = f.finish === finish ? '' : finish),
      };
    }
    case 'Sets': {
      const code = mark.setCode?.toLowerCase();
      if (code)
        return { active: f.set === code, select: () => f.selectSet(f.set === code ? null : code) };
    }
  }
  return undefined;
}

export interface MarkActions {
  chosen: (section: InsightChart, point: InsightPoint) => boolean | undefined;
  choose: (section: InsightChart, point: InsightPoint) => void;
  lookup: ChartActions['lookup'];
  /** A mark with no count is shown, but is no button and no stop unless it is the chosen one. */
  skipEmpty?: boolean;
}

export function markActions(actions?: ChartActions | MarkActions): MarkActions | undefined {
  if (!actions || 'chosen' in actions) return actions;
  return {
    chosen: (section, point) => choice(actions.filters, section, point)?.active,
    choose: (section, point) => {
      choice(actions.filters, section, point)!.select();
      actions.changed();
    },
    lookup: actions.lookup,
  };
}

@Directive({ selector: '[appChart]', standalone: true })
export class ChartGroupDirective {
  readonly section = input.required<InsightChart>({ alias: 'appChart' });
  readonly actions = input<MarkActions | undefined, ChartActions | MarkActions | undefined>(
    undefined,
    { transform: markActions },
  );
  readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  @HostBinding('attr.role') get role() {
    return this.actions() ? 'group' : null;
  }
  @HostBinding('attr.aria-label') get name() {
    return this.actions() ? this.section().title : null;
  }
  readonly current = signal(0);
  readonly tabStop = computed(() => {
    const chart = this.section();
    const marks: readonly InsightPoint[] = chart.slices ?? chart.points;
    const at = Math.min(this.current(), marks.length - 1);
    return marks[at] && this.skips(marks[at]) ? marks.findIndex((m) => !this.skips(m)) : at;
  });
  /** Shown, but no button and no stop: see MarkActions.skipEmpty. */
  skips(point: InsightPoint): boolean {
    const a = this.actions();
    return !!a?.skipEmpty && !point.value && !a.chosen(this.section(), point);
  }
}

// The shared tablist selects on movement. Here arrows only preview a mark.
@Directive({
  selector: '[appMark]',
  standalone: true,
})
export class ChartMarkDirective {
  readonly group = inject(ChartGroupDirective, { optional: true });
  readonly point = input.required<InsightPoint>({ alias: 'appMark' });
  readonly index = input.required<number>();
  // Passive elements (extra legend, artwork) have no standalone keyboard behaviour outside collection Insights.
  readonly passive = input(false);
  // SVG arcs share the accessible legend button.
  readonly proxy = input(false);
  readonly button = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly actions = computed(() => this.group?.actions());
  private readonly skipped = computed(() => !!this.group?.skips(this.point()));
  readonly selected = computed(() => {
    const a = this.actions();
    return this.skipped() ? undefined : a?.chosen(this.group!.section(), this.point());
  });
  readonly enabled = computed(
    () =>
      !!(
        this.selected() !== undefined ||
        (this.actions() && this.group!.section().money && this.point().oracleId)
      ),
  );
  readonly role = computed(() =>
    this.enabled() && !this.proxy() ? 'button' : this.passive() ? null : 'img',
  );

  readonly tab = computed(() => {
    if (!this.actions()) return this.passive() ? null : 0;
    if (this.proxy() || !this.role() || this.skipped()) return null;
    if (this.passive() && !this.group!.section().money) return -1;
    return this.index() === this.group!.tabStop() ? 0 : -1;
  });
  @HostBinding('attr.role') get markRole() {
    return this.role();
  }
  @HostBinding('attr.tabindex') get tabIndex() {
    // A mark undone while it has nothing in it is no stop any more, but keeps the focus it holds.
    const held = this.skipped() && this.button === document.activeElement;
    // Chrome makes an SVG shape with a focus listener a tab stop of its own; a drawing's key is not one.
    const drawn = this.proxy() && this.button instanceof SVGElement;
    return this.tab() ?? (held || drawn ? -1 : null);
  }
  @HostBinding('attr.aria-pressed') get state() {
    return this.proxy() ? null : this.selected();
  }
  @HostBinding('class.chart-selected') get highlighted() {
    return this.selected();
  }
  @HostBinding('class.chart-action') get interactive() {
    return this.enabled();
  }
  @HostBinding('class.chart-empty') get empty() {
    return this.skipped();
  }

  @HostListener('focus') focus() {
    if (this.actions() && this.role()) this.group!.current.set(this.index());
  }
  @HostListener('click') activate() {
    if (!this.actions()) return;
    if (this.proxy()) {
      // The drawing's key: its legend rows, or a host's own rows named after their marks.
      const legend =
        this.group!.host.querySelector<HTMLElement>(`[data-mark-key="${this.point().label}"]`) ??
        this.group!.host.querySelectorAll<HTMLElement>('.pc-legend-row')[this.index()];
      legend.focus({ preventScroll: true });
      legend.click();
      return;
    }
    if (!this.enabled()) {
      if (this.passive() && !this.group!.section().money)
        this.group!.host.querySelectorAll<HTMLElement>('.stack [tabindex]')[this.index()]?.focus({
          preventScroll: true,
        });
      else this.button.focus({ preventScroll: true });
      return;
    }
    this.button.focus({ preventScroll: true });
    if (this.selected() !== undefined) {
      this.actions()!.choose(this.group!.section(), this.point());
    } else this.actions()!.lookup(this.point(), this.button, this.group!.section().title);
  }
  @HostListener('keydown', ['$event']) key(event: KeyboardEvent) {
    if (!this.actions()) return;
    if (this.enabled() && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      this.activate();
      return;
    }
    const step = (
      { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>
    )[event.key];
    if (!step) return;
    event.preventDefault();
    const marks = Array.from(
      this.group!.host.querySelectorAll<HTMLElement>(
        '[tabindex]:not([inert] *):not(.key *):not(.pc-wrap *)',
      ),
    );
    // Skipped marks have no stop, so there the place in the list is not the index.
    const i = this.group!.actions()?.skipEmpty ? marks.indexOf(this.button) : this.index();
    marks[(i + step + marks.length) % marks.length]?.focus();
  }
}

// Reconciliation can detach a focused keyed row. Read its old identity before
// Angular moves it, then recover focus only if nobody else has taken it.
export function insightRowFocus() {
  const injector = inject(Injector);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const group = inject(ChartGroupDirective, { optional: true });
  type Row = { key?: string; label: string };
  let previous: Row[] | undefined;
  return (rows: Row[]) => {
    const before = previous;
    previous = rows;
    if (!before || before === rows) return;
    const mark = document.activeElement;
    if (!(mark instanceof HTMLElement) || !host.contains(mark)) return;
    const stops = host.querySelectorAll('[tabindex]:not(.pc-wrap *), .chart-empty');
    const old = before[Array.from(stops).indexOf(mark)];
    if (!old) return;
    const index = rows.findIndex((row) => (row.key ?? row.label) === (old.key ?? old.label));
    if (index < 0) return;
    group?.current.set(index);
    afterNextRender(
      () => {
        if (mark.isConnected && document.activeElement === document.body)
          mark.focus({ preventScroll: true });
      },
      { injector },
    );
  };
}

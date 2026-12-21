import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { symbolsToText } from '../../utils/mana.utils';

interface Pip {
  symbol: string;
  cls: string;
}

@Component({
  selector: 'app-mana-cost',
  standalone: true,
  imports: [CommonModule],
  template: `
    <span class="mana-cost-row" [attr.role]="text ? 'img' : null" [attr.aria-label]="text || null">
      <i
        *ngFor="let p of pips"
        class="ms ms-cost ms-shadow"
        [ngClass]="p.cls"
        aria-hidden="true"
      ></i>
    </span>
  `,
  styles: [
    `
      /* The symbols are drawn in em, so a long cost grows with the row type (text size and zoom).
         The cost never runs past its container's width: past it the symbols wrap onto another
         line, as a seven-symbol cost does at 200% text and zoom 2 on a phone (MtgEngine#657).
         It does not shrink beside other content in a flex row: it wraps only when it alone is
         wider than the row, as before the wrap, when a row that would not wrap never shrank.
         A wrapped line keeps the side the host gives the cost: a host that sets
         justify-content: flex-end on app-mana-cost (a cost at the end of its row) ends every
         line at the right; any other host starts them at the left. */
      :host {
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
        max-width: 100%;
      }
      .mana-cost-row {
        display: inline-flex;
        flex-wrap: wrap;
        justify-content: inherit;
        gap: 1px;
        align-items: center;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ManaCostComponent {
  pips: Pip[] = [];
  /** The cost in words, read in place of the glyphs. Empty for a card with no cost. */
  text = '';

  @Input() set cost(val: string | null | undefined) {
    this.pips = val ? parseCost(val) : [];
    this.text = symbolsToText(this.pips.map((p) => p.symbol));
  }
}

// Map symbol to mana-font class suffix
const COLOR_CLASS: Record<string, string> = {
  W: 'ms-w',
  U: 'ms-u',
  B: 'ms-b',
  R: 'ms-r',
  G: 'ms-g',
  C: 'ms-c',
  X: 'ms-x',
  Y: 'ms-y',
  Z: 'ms-z',
  T: 'ms-tap',
  Q: 'ms-untap',
  S: 'ms-s',
  E: 'ms-e',
};

function parseCost(cost: string): Pip[] {
  const pips: Pip[] = [];

  // Scryfall brace notation: {2}{W}{B}, {W/U}, {2/W}, {W/P}, etc.
  if (cost.includes('{')) {
    const re = /\{([^}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(cost)) !== null) {
      const sym = m[1].toUpperCase();
      if (/^\d+$/.test(sym)) {
        pips.push({ symbol: sym, cls: `ms-${sym}` });
      } else if (sym.includes('/')) {
        pips.push({ symbol: sym, cls: `ms-${sym.replace(/\//g, '').toLowerCase()}` });
      } else {
        pips.push({ symbol: sym, cls: COLOR_CLASS[sym] ?? `ms-${sym.toLowerCase()}` });
      }
    }
    return pips;
  }

  // Plain format fallback: 2WW, WUBRGC
  let i = 0;
  while (i < cost.length) {
    if (cost[i] >= '0' && cost[i] <= '9') {
      let num = '';
      while (i < cost.length && cost[i] >= '0' && cost[i] <= '9') num += cost[i++];
      pips.push({ symbol: num, cls: `ms-${num}` });
    } else {
      const sym = cost[i].toUpperCase();
      pips.push({ symbol: sym, cls: COLOR_CLASS[sym] ?? 'ms-c' });
      i++;
    }
  }
  return pips;
}

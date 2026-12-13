import { Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { renderManaSymbols } from '../utils/mana.utils';
import { escapeHtml } from '../utils/html.utils';
import { KeywordLinkService } from '../services/keyword-link.service';

/**
 * Renders a card's oracle text: mana and loyalty symbols as glyphs, keywords as links to
 * the knowledge base.
 *
 * The keyword list is not here. It was — sixteen names in a const array, copied from a
 * `KeywordAbility` enum — so a card reading "Cascade", "Landfall" or "Cumulative Upkeep"
 * linked nothing. {@link KeywordLinkService} holds the terms the server derives from the
 * Comprehensive Rules, which is all of them and stays current on its own.
 *
 * It also renders user-written text — forum posts, deck descriptions, profile comments —
 * and its output is trusted with `bypassSecurityTrustHtml`. So every character of the
 * input is escaped first (quotes included), and only well-formed symbols become markup;
 * a brace pair holding anything else stays text (issue #23).
 */
@Pipe({ name: 'oracleSymbols', standalone: true, pure: true })
export class OracleSymbolsPipe implements PipeTransform {
  constructor(
    private sanitizer: DomSanitizer,
    private keywords: KeywordLinkService,
  ) {}

  transform(text: string | null | undefined): SafeHtml {
    if (!text) return '';
    const withSymbols = renderManaSymbols(escapeHtml(text)).replace(/\n/g, '<br>');

    // Loyalty costs appear at the start of planeswalker ability lines: +1:, −2:, 0:
    const withLoyalty = withSymbols.replace(/(^|<br>)([-+−]?)(\d+|X):/g, (_, prefix, sign, num) => {
      const n = num.toLowerCase();
      let cls: string;
      if (sign === '+') cls = `ms-loyalty-up ms-loyalty-${n}`;
      else if (sign === '-' || sign === '−') cls = `ms-loyalty-down ms-loyalty-${n}`;
      else cls = 'ms-loyalty-zero';
      return `${prefix}<i class="ms ${cls}"></i>:`;
    });

    return this.sanitizer.bypassSecurityTrustHtml(this.keywords.linkify(withLoyalty));
  }
}

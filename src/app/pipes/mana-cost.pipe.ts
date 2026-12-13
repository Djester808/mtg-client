import { Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { renderManaSymbols } from '../utils/mana.utils';
import { escapeHtml } from '../utils/html.utils';

@Pipe({ name: 'manaCost', standalone: true, pure: true })
export class ManaCostPipe implements PipeTransform {
  constructor(private sanitizer: DomSanitizer) {}

  transform(text: string | null | undefined): SafeHtml {
    if (!text) return '';
    // The result is trusted below, so the input is escaped first: it is Scryfall data
    // today, but nothing about the pipe says so, and it once did no escaping at all.
    // Symbols go through the shared map — the naive lowercase-and-strip-slashes this pipe
    // used to do rendered {T} as the nonexistent ms-t instead of ms-tap.
    const html = renderManaSymbols(escapeHtml(text)).replace(/\n/g, '<br>');
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }
}

import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * What a deck or binder tile's art area says when it has no picture (MtgEngine#1099). Project it
 * into the cover's `app-tile-art`; the `library-cover` mixin supplies the surface, the text size
 * and the query container. Where a word does not fit whole, an icon stands instead.
 */
@Component({
  selector: 'app-no-art',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="no-art">{{ cards ? 'No cover' : 'No cards yet' }}</span>
    <i class="no-art-icon bi bi-image"></i>`,
  styles: `
    :host {
      display: contents;
    }
    .no-art {
      padding: 0 4px;
      text-align: center;
      line-height: 1.4;
    }
    /* The size of the failed picture's icon, at every text size. */
    .no-art-icon {
      display: none;
      font-size: calc(15px * var(--text-scale, 1));
    }
    /* A phone's art column at large text is narrower than a word: the icon alone. */
    @container (max-width: 5.5em) {
      .no-art {
        display: none;
      }
      .no-art-icon {
        display: block;
      }
    }
  `,
})
export class NoArtComponent {
  /** How many cards the deck or binder holds, on every board. */
  @Input({ required: true }) cards!: number;
}

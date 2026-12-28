import { ChangeDetectionStrategy, Component, HostBinding, Input } from '@angular/core';

/** The surrounding link or card button already supplies the accessible name.
 * One native image request gives both the artwork and a reliable failure signal. */
@Component({
  selector: 'app-tile-art',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (image) {
      <img
        [attr.loading]="lazy ? 'lazy' : null"
        [src]="image"
        alt=""
        draggable="false"
        (error)="image = null"
      />
    } @else {
      <ng-content />
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: hidden;
      pointer-events: none;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center top;
    }
    /* Match the card-art-crop treatment on both faces. */
    :host(.card-face) img {
      width: 108%;
      max-width: none;
      height: 108%;
      margin-left: -4%;
      position: relative;
      top: -4%;
      object-position: center;
    }
  `,
})
export class TileArtComponent {
  @Input() lazy = false;
  protected image: string | null = null;
  @HostBinding('attr.aria-hidden') readonly decorative = true;

  @HostBinding('class.no-cover') get missing(): boolean {
    return !this.image;
  }

  /** A changed printing, cover or face gets its own attempt after a failed load. */
  @Input({ required: true }) set src(url: string | null) {
    this.image = url;
  }
}

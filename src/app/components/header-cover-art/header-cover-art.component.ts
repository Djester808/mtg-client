import { TileArtComponent } from '../tile-art/tile-art.component';
import { NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * What a detail page's cover button holds, the same on a binder and a deck (MtgEngine#1098):
 * the picture, or a pencil while there is none. The button and its look (`.header-cover`,
 * styles/global.scss) stay with the page.
 */
@Component({
  selector: 'app-header-cover-art',
  standalone: true,
  imports: [TileArtComponent, NgIf],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: contents; }'],
  template: `<div class="header-cover-art" [class.no-cover]="!uri">
    <app-tile-art framed class="w-full h-full" *ngIf="uri" [src]="uri" />
    <span class="header-cover-placeholder" *ngIf="!uri"
      ><i class="bi bi-pencil" aria-hidden="true"></i
    ></span>
    <div class="header-cover-overlay"><i class="bi bi-pencil" aria-hidden="true"></i></div>
  </div>`,
})
export class HeaderCoverArtComponent {
  @Input() uri: string | null | undefined = null;
}

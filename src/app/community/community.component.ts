import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ScrollEdgesDirective } from '../directives/scroll-edges.directive';

/**
 * The community section's tab strip and outlet. Where the strip sits is `appScrollEdges`' job:
 * the fade on whichever edge has more strip past it, the active tab kept centred until the
 * reader moves the strip, and a focused tab brought clear of the fade (MtgEngine#654, #670).
 * This component used to carry its own copy of each; the deck board and the suggestions chips
 * need the same, and a second copy is how two strips drift apart.
 */
@Component({
  selector: 'app-community',
  standalone: true,
  imports: [CommonModule, RouterModule, ScrollEdgesDirective],
  templateUrl: './community.component.html',
  styleUrls: ['./community.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityComponent {}

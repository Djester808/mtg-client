import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

/**
 * What an address the app has no route for shows, in place of the blank shell it used to.
 *
 * It shows back the address that missed, because a mistyped link is the usual cause and the
 * person can only see that if the page repeats it, and offers one way out: Home. The navbar
 * stays above it, so every other section is still one tap away.
 */
@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [AsyncPipe, RouterLink],
  templateUrl: './not-found.component.html',
  styleUrls: ['./not-found.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {
  /**
   * The address that matched nothing, without its query or fragment. Read from the route
   * rather than once at creation: one missing address to another reuses this component.
   */
  readonly path$ = inject(ActivatedRoute).url.pipe(
    map((segments) => '/' + segments.map((segment) => segment.path).join('/')),
  );
}

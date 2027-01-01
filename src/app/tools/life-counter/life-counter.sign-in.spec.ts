import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { SignInReturn } from '../../services/sign-in-return.service';
import { LifeCounterComponent } from './life-counter.component';

describe('LifeCounterComponent, coming back from signing in', () => {
  /** The component as the router builds it, with what `keep` hands back. */
  function openSeat(kept: string | undefined): string | null {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, LifeCounterComponent],
      providers: [
        provideRouter([]),
        provideMockStore(),
        { provide: SignInReturn, useValue: { keep: () => kept, signIn: () => undefined } },
      ],
    });
    return TestBed.createComponent(LifeCounterComponent).componentInstance.openSeatId();
  }

  it('opens the seat sheet that was open', () => expect(openSeat('seat-2')).toBe('seat-2'));

  it('opens no sheet when none was', () => expect(openSeat(undefined)).toBeNull());
});

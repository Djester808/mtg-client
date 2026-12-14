import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appConfig } from '../app.config';
import { AppTitleStrategy } from './app-title.strategy';

@Component({ standalone: true, template: '' })
class BlankPageComponent {}

describe('AppTitleStrategy', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'decks', title: 'My Decks', component: BlankPageComponent },
          {
            path: 'community',
            component: BlankPageComponent,
            children: [{ path: 'players', title: 'Players', component: BlankPageComponent }],
          },
          { path: 'untitled', component: BlankPageComponent },
        ]),
        { provide: TitleStrategy, useClass: AppTitleStrategy },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('is the title strategy the app is configured with', () => {
    const provider = appConfig.providers.find(
      (p) => (p as { provide?: unknown }).provide === TitleStrategy,
    ) as { useClass?: unknown } | undefined;

    expect(provider?.useClass).toBe(AppTitleStrategy);
  });

  it('puts the page name before the app name', async () => {
    await harness.navigateByUrl('/decks');

    expect(TestBed.inject(Title).getTitle()).toBe('My Decks - Compleat');
  });

  it('takes the deepest titled route of a nested page', async () => {
    await harness.navigateByUrl('/community/players');

    expect(TestBed.inject(Title).getTitle()).toBe('Players - Compleat');
  });

  it('falls back to the bare app name, not "undefined - Compleat", for an untitled route', async () => {
    await harness.navigateByUrl('/decks');
    await harness.navigateByUrl('/untitled');

    expect(TestBed.inject(Title).getTitle()).toBe('Compleat');
  });
});

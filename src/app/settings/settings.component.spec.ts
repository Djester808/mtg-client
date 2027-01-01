import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { SelectMenuComponent } from '../components/select-menu/select-menu.component';
import { SettingsComponent } from './settings.component';
import { BreakpointsService } from '../shared/breakpoints.service';
import { UI_PREFERENCES_KEY } from '../services/ui-preferences.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

describe('Searchable settings', () => {
  const phone = signal(false);
  beforeEach(() => {
    phone.set(false);
    localStorage.removeItem(UI_PREFERENCES_KEY);
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: null } } }),
        { provide: BreakpointsService, useValue: { isPhone: phone } },
      ],
    });
  });
  describe('account card verification status', () => {
    function accountCard(emailVerified: boolean | null) {
      if (emailVerified !== null) TestBed.inject(MockStore).setState({ auth: { token: 'jwt' } });
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.componentInstance.category.set('Account');
      fixture.detectChanges();
      return fixture;
    }
    async function answer(emailVerified: boolean) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.inject(HttpTestingController).expectOne('/api/account').flush({
        id: 'u',
        username: 'Nissa',
        email: 'n@example.test',
        emailVerified,
        createdAt: '',
      });
    }
    const status = (el: HTMLElement) => el.querySelector('.setting-verification');

    it('says the email is verified when the server says so', async () => {
      const fixture = accountCard(true);
      await answer(true);
      fixture.detectChanges();
      expect(status(fixture.nativeElement)?.textContent?.trim()).toBe('Email verified');
    });

    it('points an unverified account at Account & security', async () => {
      const fixture = accountCard(false);
      await answer(false);
      fixture.detectChanges();
      expect(status(fixture.nativeElement)?.textContent).toContain('Email not verified');
      expect(status(fixture.nativeElement)?.textContent).toContain('Account & security');
    });

    it('says nothing about verification while signed out', async () => {
      const fixture = accountCard(null);
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.inject(HttpTestingController).expectNone('/api/account');
      expect(status(fixture.nativeElement)).toBeNull();
    });
  });
  afterEach(() => localStorage.removeItem(UI_PREFERENCES_KEY));
  it('offers both choices in the shared dropdown and saves the picked value', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const page = fixture.componentInstance;
    page.category.set('Navigation');
    fixture.detectChanges();
    const menus = fixture.debugElement.queryAll(By.directive(SelectMenuComponent));
    expect(menus.map((m) => m.componentInstance.ariaLabel)).toEqual([
      'Startup screen',
      'Desktop navigation',
    ]);
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    menus[0].componentInstance.valueChange.emit('/tools');
    menus[1].componentInstance.valueChange.emit('compact');
    expect(page.preferences.state()).toEqual(
      jasmine.objectContaining({ startup: '/tools', navigation: 'compact' }),
    );
    page.preferences.update({ startup: '/', navigation: 'top' });
    fixture.destroy();
  });

  it('publishes the text slider limit for layouts that pin controls up to that scale', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const slider: HTMLInputElement = fixture.nativeElement.querySelector('#text-size');
    expect(slider.max).toBe('160');
    expect(fixture.nativeElement.textContent).toContain('Scale text from 85% to 160%.');
    expect(document.documentElement.style.getPropertyValue('--max-text-scale')).toBe('1.6');
  });

  it('searches across categories and supports phone category navigation', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.visible().some((s) => s.id === 'text')).toBeTrue();
    page.query.set('password');
    fixture.detectChanges();
    expect(page.visible().map((s) => s.id)).toEqual(['account']);
    page.query.set('no such preference');
    expect(page.visible()).toEqual([]);
    page.query.set('');
    phone.set(true);
    fixture.detectChanges();
    expect(page.showCategories()).toBeTrue();
    expect(page.visible()).toEqual([]);
    page.category.set('Navigation');
    fixture.detectChanges();
    expect(page.visible().map((s) => s.id)).toEqual(['startup', 'navigation']);
    page.setNavigation('expanded');
    expect(page.preferences.state().navigation).toBe('expanded');
    page.setNavigation('unknown');
    expect(page.preferences.state().navigation).toBe('expanded');
    page.preferences.update({ navigation: 'top' });
    fixture.destroy();
  });
});

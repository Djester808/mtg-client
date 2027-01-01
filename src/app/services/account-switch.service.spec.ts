import { TestBed } from '@angular/core/testing';
import { AccountSwitch, PAGE_LOCATION } from './account-switch.service';
import { ToastService } from './toast.service';

describe('AccountSwitch', () => {
  let location: { pathname: string; reload: jasmine.Spy; replace: jasmine.Spy };
  let toast: jasmine.SpyObj<ToastService>;

  beforeEach(() => {
    location = { pathname: '/', reload: jasmine.createSpy(), replace: jasmine.createSpy() };
    toast = jasmine.createSpyObj('ToastService', ['show']);
    TestBed.configureTestingModule({
      providers: [
        { provide: PAGE_LOCATION, useValue: location },
        { provide: ToastService, useValue: toast },
      ],
    });
  });
  afterEach(() => sessionStorage.removeItem('auth_switched'));

  for (const [path, list] of [
    ['/deck/d1', '/deck'],
    ['/collection/c1', '/collection'],
  ])
    it('leaves ' + path + ', which only its owner may see, for ' + list, () => {
      location.pathname = path;
      TestBed.inject(AccountSwitch).leave('Nissa');
      expect(location.replace).toHaveBeenCalledOnceWith(list);
      expect(location.reload).not.toHaveBeenCalled();
    });

  for (const path of [
    '/',
    '/deck',
    '/deck/',
    '/deck/build',
    '/collection',
    '/forum/deck/d1',
    '/u/nissa/collection',
  ])
    it('starts ' + path + ' again where it is', () => {
      location.pathname = path;
      TestBed.inject(AccountSwitch).leave('Nissa');
      expect(location.reload).toHaveBeenCalledTimes(1);
      expect(location.replace).not.toHaveBeenCalled();
    });

  it('takes a deck whose id only starts like "build" to the list', () => {
    location.pathname = '/deck/build-7';
    TestBed.inject(AccountSwitch).leave('Nissa');
    expect(location.replace).toHaveBeenCalledOnceWith('/deck');
  });

  it('says once, on the page that started again, who is signed in now', () => {
    const service = TestBed.inject(AccountSwitch);
    service.leave('Nissa');
    service.announce();
    service.announce();
    expect(toast.show).toHaveBeenCalledOnceWith('Signed in as Nissa in another tab.', 'info', 5000);
  });

  it('says nothing on an ordinary start', () => {
    TestBed.inject(AccountSwitch).announce();
    expect(toast.show).not.toHaveBeenCalled();
  });
});

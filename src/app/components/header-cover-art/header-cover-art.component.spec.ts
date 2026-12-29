import { TestBed } from '@angular/core/testing';
import { HeaderCoverArtComponent } from './header-cover-art.component';

describe('HeaderCoverArtComponent', () => {
  function draw(uri: string | null) {
    const fixture = TestBed.createComponent(HeaderCoverArtComponent);
    fixture.componentRef.setInput('uri', uri);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      image: el.querySelector<HTMLElement>('.header-cover-art')!.style.backgroundImage,
      placeholder: el.querySelector('.header-cover-placeholder .bi-pencil'),
    };
  }

  it('draws the cover picture and no placeholder', () => {
    const cover = draw('https://example.test/art.jpg');
    expect(cover.image).toBe('url("https://example.test/art.jpg")');
    expect(cover.placeholder).toBeNull();
  });

  it('shows a pencil while there is no cover', () => {
    const cover = draw(null);
    expect(cover.image).toBe('none');
    expect(cover.placeholder).not.toBeNull();
  });
});

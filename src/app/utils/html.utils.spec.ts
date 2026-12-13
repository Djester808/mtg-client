import { escapeHtml } from './html.utils';

describe('escapeHtml', () => {
  it('escapes the five characters that matter in content and quoted attributes', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('escapes & first, so an entity in the input is shown, not decoded', () => {
    expect(escapeHtml('&quot;')).toBe('&amp;quot;');
  });

  it('leaves ordinary text alone', () => {
    expect(escapeHtml('Draw a card — then {W}.')).toBe('Draw a card — then {W}.');
  });
});

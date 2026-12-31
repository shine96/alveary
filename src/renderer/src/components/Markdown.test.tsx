import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown';

const html = (text: string) =>
  renderToStaticMarkup(<Markdown text={text} />)
    .replace('<div class="markdown">', '')
    .replace(/<\/div>$/, '');

describe('Markdown', () => {
  it('renders the common syntax', () => {
    expect(html('# T\n\na **b** `c<d>`\ne')).toBe(
      '<h3 class="md-h1">T</h3><p>a <strong>b</strong> <code>c&lt;d&gt;</code><br/>e</p>',
    );
    expect(html('3. x\n4. y')).toBe('<ol start="3"><li>x</li><li>y</li></ol>');
    expect(html('- [x] x')).toBe('<ul><li class="md-task">☑ x</li></ul>');
    expect(html('```ts\n1 < 2\n```')).toBe('<pre><code>1 &lt; 2</code></pre>');
    expect(html('|a|\n|-:|\n|1|')).toContain('<td style="text-align:right">1</td>');
    expect(html('R&amp;D & Q')).toBe('<p>R&amp;D &amp; Q</p>');
  });

  it('never runs html, loads images or links to anything but web pages', () => {
    const text = '<img src=x onerror=alert(1)>\n\n![a](https://evil.test/?q=1) [b](javascript:x)';
    const result = html(text);
    expect(result).not.toContain('<img');
    expect(result).toContain('&lt;img src=x');
    expect(result).toContain('<a href="https://evil.test/?q=1"');
    expect(result).not.toContain('href="javascript');
  });

  it('copes with half written text', () => {
    expect(html('```js\nlet a')).toBe('<pre><code>let a</code></pre>');
    expect(html('**bo')).toBe('<p>**bo</p>');
  });
});

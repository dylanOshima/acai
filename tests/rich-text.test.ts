// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { richText } from '../src/ui/rich-text';

const html = (s: string) => {
  const d = document.createElement('div');
  d.append(richText(s));
  return d.innerHTML;
};

describe('richText (lesson light markdown)', () => {
  it('renders **bold** as <strong>', () => {
    expect(html('This is a **sine wave** at 220 Hz.')).toBe('This is a <strong>sine wave</strong> at 220 Hz.');
  });
  it('renders `code` and line breaks', () => {
    expect(html('Turn `K2`\nthen listen')).toBe('Turn <code>K2</code><br>then listen');
  });
  it('never interprets HTML in lesson text', () => {
    expect(html('<img src=x onerror=alert(1)> **b**')).toBe('&lt;img src=x onerror=alert(1)&gt; <strong>b</strong>');
  });
  it('leaves an unmatched ** as literal text', () => {
    expect(html('a ** b')).toBe('a ** b');
  });
});

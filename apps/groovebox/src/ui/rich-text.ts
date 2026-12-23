// Light markdown for lesson text (spec §6 Step.body): **bold**, `code`, line breaks.
// Builds DOM nodes directly; lesson text is data and is never parsed as HTML.
const TOKEN = /\*\*(.+?)\*\*|`([^`]+)`|\n/g;

export function richText(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) frag.append(text.slice(last, i));
    if (m[1] !== undefined) {
      const b = document.createElement('strong');
      b.textContent = m[1];
      frag.append(b);
    } else if (m[2] !== undefined) {
      const c = document.createElement('code');
      c.textContent = m[2];
      frag.append(c);
    } else {
      frag.append(document.createElement('br'));
    }
    last = i + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

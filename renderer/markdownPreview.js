import { Marked } from './vendor/marked.mjs';

const markdown = new Marked({ gfm: true, async: false });
markdown.use({
  renderer: {
    html({text}) {
      return text.replace(/[&<>]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;'})[character]);
    },
  },
});

// Accept Japanese IME heading input without rewriting the source or fenced code.
function normalizeHeadings(source) {
  let fence = null;
  return source.split(/(?<=\n)/).map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      return line;
    }
    if (marker) { fence = marker[1]; return line; }
    return line.replace(/^( {0,3})([＃#]{1,6})(?:[ \t　]+|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]))(?=\S)/u,
      (_match, indent, marks) => indent + '#'.repeat(marks.length) + ' ');
  }).join('');
}

export const isMarkdownPath = path => /\.(?:md|markdown|mdown|mkd)$/i.test(path ?? '');

export function renderMarkdown({ document: { content } }) {
  if (typeof content !== 'string' || content.length > 100000) {
    throw new Error('プレビューできるのは100,000文字までです。');
  }
  return markdown.parse(normalizeHeadings(content));
}

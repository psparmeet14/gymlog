/* learn.html must say exactly what Appendix A of docs/ROADMAP.md says, in the same order. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/shell.mjs';

const html = readFileSync(join(ROOT, 'learn.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, ''),
  roadmap = readFileSync(join(ROOT, 'docs/ROADMAP.md'), 'utf8');
const between = (s, from, to) => s.split(from)[1].split(to)[0];
/** Blocks of a page as "tag: text", in order. */
const blocks = part =>
  [...part.matchAll(/<(h1|h2|p|li|td)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, tag, inner]) => {
    const text = inner
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .replace(/&amp;/g, '&')
      .trim();
    assert.doesNotMatch(text, /&\w+;/, 'an entity this test does not decode');
    return `${tag}: ${text}`;
  });
const plain = md => md.replace(/\*([^*]+)\*/g, '$1').trim();

const appLink = /<section class="card" id="numbers">[\s\S]*?<\/section>/;
const [words, sources] = html.replace(appLink, '').replace('<h2>Where the numbers come from</h2>', '\0').split('\0');

test('the words are Appendix A, word for word and in order', () => {
  const copy = between(roadmap, '### The basics\n', '### "Your numbers" calculator rules');
  const expected = ['h1: The basics'];
  for (const line of copy.split('\n')) {
    const [, head, item, text] = line.match(/^(?:#### (.+)|(?:-|\d+\.) (.+)|(\S.*))$/) || [];
    if (head && head !== 'Footer') expected.push(`h2: ${plain(head)}`);
    if (item) expected.push(`li: ${plain(item)}`);
    if (text) expected.push(`p: ${plain(text)}`);
  }
  assert.ok(expected.length > 60, 'Appendix A was found');
  const footer = between(html, '<footer', '</footer>');
  assert.deepEqual([...blocks(words), ...blocks('<footer' + footer)], expected);
});

test('the sources are the table in Appendix A', () => {
  const table = between(roadmap, '### Where the numbers come from', '\n---');
  const cells = table
    .split('\n')
    .filter(l => l.startsWith('| ') && !l.startsWith('| Claim'))
    .flatMap(l => l.split('|').slice(1, 3))
    .map(c => `td: ${c.replace(' (Appendix C)', '').trim()}`); // an appendix the page doesn't have
  assert.equal(cells.length, 30);
  assert.deepEqual(blocks(between(sources, '<tbody>', '</tbody>')), cells);
});

test('the short version is always open, the rest is closed until tapped, and there are no images or scripts', () => {
  assert.match(html, /<section class="card learn">\s*<h2>The short version<\/h2>/);
  assert.equal([...html.matchAll(/<details\b/g)].length, 10);
  assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
  assert.doesNotMatch(html, /<(img|svg|picture|script)\b/);
  assert.match(html.match(appLink)[0], /<a [^>]*href="\.\/#numbers"/);
});

test('it can be found and shared: a title, a description, and safe links out', () => {
  assert.match(html, /<title>[^<]{20,65}<\/title>/);
  assert.match(html, /name="description"\s+content="[^"]{50,160}"/);
  const out = [...html.matchAll(/<a\b[^>]*href="http[^>]*>/g)].map(m => m[0]);
  assert.ok(out.length >= 15);
  for (const a of out) {
    assert.match(a, /href="https:/);
    assert.match(a, /target="_blank"/);
    assert.match(a, /rel="noopener"/);
  }
});

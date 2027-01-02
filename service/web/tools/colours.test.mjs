// Every pair of colours that meet on the site is easy to tell apart, in the light and in the dark theme.
// Run: node --test tools/*.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/styles/_colours.scss', import.meta.url), 'utf8');
const colours = Object.fromEntries(
  [...source.matchAll(/^\$([\w-]+):\s*\(\s*light:\s*(#\w{6}),\s*dark:\s*(#\w{6}),?\s*\);/gm)].map(
    ([, name, light, dark]) => [name, { light, dark }],
  ),
);

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

/** WCAG 2.1 AA: 4.5 for words, 3 for the edge of what can be pressed and for signs. */
const WORDS = [
  ['ink', ['page', 'card', 'chosen', 'next', 'picture']],
  ['quiet', ['page', 'card', 'chosen', 'next']],
  ['main', ['page', 'card', 'picture']],
  ['on-picture', ['picture']],
  ['on-main', ['main']],
  ['on-chosen', ['chosen']],
  ['ok', ['ok-soft', 'card', 'page']],
  ['warn', ['warn-soft', 'card', 'page']],
  ['bad', ['bad-soft', 'card', 'page']],
  ['on-bad', ['bad']],
];
const SIGNS = [
  ['edge', ['page', 'card']],
  ['main', ['next', 'chosen']],
  // In the light theme the dot is always inside a ring of the main colour.
  ['dot', ['device']],
];

for (const [least, pairs] of [
  [4.5, WORDS],
  [3, SIGNS],
]) {
  for (const [front, backs] of pairs) {
    for (const back of backs) {
      for (const theme of ['light', 'dark']) {
        test(`${front} on ${back}, ${theme}`, () => {
          assert.ok(colours[front] && colours[back], 'the colour is not in _colours.scss');
          const found = contrast(colours[front][theme], colours[back][theme]);
          assert.ok(found >= least, `${found.toFixed(2)} is less than ${least}`);
        });
      }
    }
  }
}

test('no page has a colour of its own, except what lies on a photo', () => {
  const styles = readFileSync(new URL('../src/styles.scss', import.meta.url), 'utf8');
  assert.doesNotMatch(styles, /#[0-9a-f]{3,8}\b/i);
});

test('a colour given to a variable of the site is worked out, not written as it stands', () => {
  const styles = readFileSync(new URL('../src/styles.scss', import.meta.url), 'utf8');
  assert.doesNotMatch(styles, /--[a-z-]+: c\./);
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { createFoundationStatus, describeFoundationStatus } from '@orbiguild/core';
import { App } from '../src/App.js';

const webFile = (path: string) => new URL(`../${path}`, import.meta.url);

function renderApp() {
  return new JSDOM(renderToStaticMarkup(createElement(App)));
}

test('guild hall page shows the exact foundation status from core and the quiet hall text', () => {
  const dom = renderApp();
  const document = dom.window.document;
  assert.equal(document.querySelectorAll('h1').length, 1);
  assert.equal(document.querySelector('h1')?.textContent, 'Foundation / No connected agents');
  assert.equal(
    document.querySelector('h1')?.textContent,
    describeFoundationStatus(createFoundationStatus()),
  );
  const paragraphs = [...document.querySelectorAll('main p')].map((p) => p.textContent);
  assert.ok(paragraphs.includes(
    'Your guild hall is quiet. No agents are connected and no quests are running.',
  ));
  assert.equal(document.querySelector('.stage')?.textContent, 'Stage 02');
  assert.equal(document.querySelector('.notice h2')?.textContent, 'Not connected to a runner');
  dom.window.close();
});

test('guild hall page keeps accessible landmarks and skip navigation', () => {
  const dom = renderApp();
  const document = dom.window.document;
  const skip = document.querySelector('a');
  assert.equal(skip?.getAttribute('href'), '#main');
  assert.equal(document.querySelector('main')?.id, 'main');
  assert.equal(document.querySelector('main')?.tabIndex, -1);
  assert.ok(document.querySelector('header'));
  assert.ok(document.querySelector('footer'));
  dom.window.close();
});

test('guild hall scene is decorative and hidden from assistive technology', () => {
  const dom = renderApp();
  const scene = dom.window.document.querySelector('.guild-hall');
  assert.ok(scene);
  assert.equal(scene.getAttribute('aria-hidden'), 'true');
  assert.equal(scene.textContent, '');
  assert.equal(scene.querySelectorAll('a, [tabindex]').length, 0);
  const image = scene.querySelector('img');
  assert.equal(image?.getAttribute('alt'), '');
  assert.equal(image?.getAttribute('src'), '/guild/hall.svg');
  dom.window.close();
});

test('unpaired guild hall page offers no quest or member controls and invents no progress', () => {
  const dom = renderApp();
  const document = dom.window.document;
  assert.equal(
    [...document.querySelectorAll('button, input, select, textarea, form, progress, meter, [role="button"]')]
      .filter((control) => !control.closest('[aria-labelledby="connection-heading"]')).length,
    0,
  );
  assert.match(document.querySelector('.records')?.textContent ?? '', /Pair with the runner to open your guild records\./);
  assert.doesNotMatch(document.body.textContent ?? '', /\b(XP|level|experience points|reward)/i);
  dom.window.close();
});

test('scene asset is self-contained, static and aligned to the 16-pixel grid', async () => {
  const svg = await readFile(webFile('public/guild/hall.svg'), 'utf8');
  const dom = new JSDOM(svg, { contentType: 'image/svg+xml' });
  const root = dom.window.document.documentElement;
  const width = Number(root.getAttribute('width'));
  const height = Number(root.getAttribute('height'));
  assert.ok(width > 0 && width % 16 === 0);
  assert.ok(height > 0 && height % 16 === 0);
  assert.equal(root.getAttribute('viewBox'), `0 0 ${width} ${height}`);
  assert.equal(root.querySelectorAll('script, image, text, animate, animateTransform, style, [href]').length, 0);
  dom.window.close();
});

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('theme colours meet WCAG AA contrast', async () => {
  const css = await readFile(webFile('src/styles.css'), 'utf8');
  const colour = (name: string): string => {
    const value = new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`).exec(css)?.[1];
    assert.ok(value, `missing colour --${name}`);
    return value;
  };
  const pairs: [string, string, number][] = [
    ['text', 'hall', 4.5],
    ['text-soft', 'hall', 4.5],
    ['link', 'hall', 4.5],
    ['link-hover', 'hall', 4.5],
    ['ink', 'parchment', 4.5],
    ['parchment', 'ink', 4.5],
    ['ink', 'field', 4.5],
    ['error', 'parchment', 4.5],
    ['error', 'field', 4.5],
    ['focus', 'hall', 3],
    ['ink', 'parchment', 3],
  ];
  for (const [front, back, minimum] of pairs) {
    const ratio = contrast(colour(front), colour(back));
    assert.ok(ratio >= minimum, `${front} on ${back} is ${ratio.toFixed(2)}`);
  }
});

test('styles load nothing remote, declare no motion and keep a visible focus ring', async () => {
  const css = await readFile(webFile('src/styles.css'), 'utf8');
  assert.doesNotMatch(css, /https?:|@import|url\(\s*["']?\/\//);
  assert.doesNotMatch(css, /animation|transition|scroll-behavior/);
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*\d+px solid/);
});

test('HTML entry point declares English, a descriptive title and responsive viewport', async () => {
  const html = await readFile(webFile('index.html'), 'utf8');
  const dom = new JSDOM(html);
  assert.equal(dom.window.document.documentElement.lang, 'en');
  assert.equal(dom.window.document.title, 'OrbiGuild — Foundation');
  assert.match(dom.window.document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '', /width=device-width/);
  dom.window.close();
});

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const languages = [
  ['', 'zh-CN', '简体中文'],
  ['fz', 'zh-TW', '繁體中文'],
  ['en', 'en', 'English'],
  ['ja', 'ja', '日本語'],
  ['ko', 'ko', '한국어'],
  ['de', 'de', 'Deutsch'],
  ['fr', 'fr', 'Français'],
  ['it', 'it', 'Italiano']
];

const file = path => new URL('../' + path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8').replaceAll('\r\n', '\n');
const load = code => JSON.parse(read('src/locales/' + (code || 'zh') + '.json'));
const template = read('src/index.html');
const reference = load('zh');
const check = process.argv.includes('--check');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

function validate(expected, actual, key) {
  if (typeof expected === 'string') {
    assert.ok(typeof actual === 'string' && actual.trim(), key + ' must have text');
    const slots = s => (s.match(/\{\w+\}/g) ?? []).sort();
    assert.deepEqual(slots(actual), slots(expected), key + ' has inconsistent placeholders');
    return;
  }
  assert.equal(Array.isArray(actual), Array.isArray(expected), key);
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), key);
  for (const k of Object.keys(expected)) validate(expected[k], actual[k], key + '.' + k);
}

for (const [code, lang, name] of languages) {
  const messages = load(code);
  validate(reference, messages, lang);
  const options = languages.map(([path, tag, label]) => {
    const value = path ? '/' + path + '/' : '/';
    return '<option lang="' + tag + '" value="' + value + '"' +
      (code === path ? ' selected' : '') + '>' + label + '</option>';
  }).join('\n            ');
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (key === 'languages') return options;
    if (key === 'lang') return lang;
    if (key === 'languageName') return name;
    if (key === 'report') return escape(messages.report).replace('{contact}',
      '<a href="mailto:hejiale.ai@outlook.com">' + escape(messages.contact) + '</a>');
    if (key === 'messages') return JSON.stringify(messages).replaceAll('<', '\\u003c');
    assert.equal(typeof messages[key], 'string', 'Unknown template key ' + key);
    return escape(messages[key]);
  });

  const dir = code ? 'docs/' + code : 'docs';
  const path = dir + '/index.html';
  if (check) {
    assert.equal(read(path), html, path + ' is stale. Run node tools/build.mjs');
  } else {
    mkdirSync(file(dir), { recursive: true });
    writeFileSync(file(path), html);
  }
  console.log((check ? 'Verified ' : 'Generated ') + path);
}

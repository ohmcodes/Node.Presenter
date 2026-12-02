import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouVersionHtml, getPassage, _setFetch, _clearCache } from '../functions/bible.js';

const html = '<div><div class="s1">Heading</div><div class="p"><span class="yv-v" v="16"></span><span class="yv-vlbl">16</span> For God <span class="wj">so loved</span> the world &amp; all.</div><div class="p"><span class="yv-v" v="17"></span><span class="yv-vlbl">17</span>He sent Him.</div></div>';

test('parseYouVersionHtml splits verses, drops headings and labels', () => {
  assert.deepEqual(parseYouVersionHtml(html), [
    { verse: 16, text: 'For God so loved the world & all.' },
    { verse: 17, text: 'He sent Him.' },
  ]);
});

test('getPassage uses YouVersion when YOUVERSION_APP_KEY is set', async () => {
  process.env.YOUVERSION_APP_KEY = 'test-key';
  _clearCache();
  let seen;
  _setFetch(async (url, opts) => { seen = { url, key: opts.headers['X-YVP-App-Key'] }; return { ok: true, status: 200, json: async () => ({ content: html }) }; });
  try {
    const r = await getPassage({ version: 'bsb', ref: 'John 3:16-17' });
    assert.match(seen.url, /\/bibles\/3034\/passages\/JHN\.3\.16-17\?format=html$/);
    assert.equal(seen.key, 'test-key');
    assert.equal(r.verses.length, 2);
  } finally { delete process.env.YOUVERSION_APP_KEY; _setFetch(null); _clearCache(); }
});

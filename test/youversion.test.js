import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouVersionHtml, getPassage, searchBible, listVersions, ensureCatalog, _setFetch, _clearCache } from '../functions/bible.js';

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

test('catalog adds licensed versions; search resolves references to text', async () => {
  process.env.YOUVERSION_APP_KEY = 'test-key';
  _clearCache();
  const calls = [];
  _setFetch(async (url) => {
    calls.push(url);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (/\/bibles\?/.test(url)) return ok({ data: [{ id: 111, localized_abbreviation: 'NIV', localized_title: 'New International Version', language_tag: 'en' }, { id: 1588, localized_abbreviation: 'AMP', localized_title: 'Amplified Bible', language_tag: 'en' }], next_page_token: null });
    if (/\/bibles\/\d+$/.test(url)) return ok({ copyright: 'Used by Permission of Biblica' });
    if (/search-verses/.test(url)) return ok({ verses: [{ reference: 'JHN.3.16' }, { reference: 'JHN.3.17' }] });
    return ok({ content: html });
  });
  try {
    await ensureCatalog();
    const ids = listVersions().map((v) => v.id);
    assert.ok(ids.includes('niv') && ids.includes('amp'));
    assert.equal(listVersions().find((v) => v.id === 'amp').searchable, true);
    const r = await searchBible({ version: 'amp', q: 'loved the world' });
    assert.equal(r.results.length, 2);
    assert.match(calls.find((u) => /search-verses/.test(u)), /bible_id=1588/);
    const p = await getPassage({ version: 'niv', ref: 'John 3:16' });
    assert.equal(p.version.copyright, 'Used by Permission of Biblica');
  } finally { delete process.env.YOUVERSION_APP_KEY; _setFetch(null); _clearCache(); }
});

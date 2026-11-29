// .stagesync export: a zip with deck.json + media/<file>. Media urls inside the deck are rewritten
// to "media/<file>" so the bundle is portable; importers/stagesync.js reverses this on import.
import fs from 'node:fs';
import JSZip from 'jszip';
import { mediaRefs, relativizeMedia } from './common.js';

export async function exportStagesync(deck) {
  const zip = new JSZip();
  const refs = mediaRefs(deck);
  const portable = relativizeMedia(deck, 'media/');
  zip.file('deck.json', JSON.stringify({ format: 'stagesync', version: 1, exportedAt: new Date().toISOString(), ...portable }, null, 2));
  for (const { file, path } of refs.values()) zip.file(`media/${file}`, fs.readFileSync(path), { compression: 'STORE' });
  return { buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), warnings: [] };
}

export function exportJson(deck) {
  return { buffer: Buffer.from(JSON.stringify(deck, null, 2)), warnings: [] };
}

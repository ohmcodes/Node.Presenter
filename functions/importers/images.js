// Image importer: one full-bleed (contain) slide per image. Used for plain image uploads and
// for PDF pages the browser renders to PNG (POST /api/decks/:token/import-images).
import { newSlide, newElement } from '../deckModel.js';
import { MediaBag, ImportError, LIMITS, IMAGE_EXTS, extOf, mimeOf } from './util.js';

export const isImageName = (name) => IMAGE_EXTS.includes(extOf(name));

// Light magic-number sniffing so a renamed file can't masquerade as an image.
export function sniffImage(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.slice(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 2).toString('latin1') === 'BM') return 'image/bmp';
  const head = buf.slice(0, 512).toString('utf8').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return null;
}

// files: [{ buffer, name, notes? }]
export function importImages(files, { title = 'Imported images', background = '#000000' } = {}) {
  if (!files?.length) throw new ImportError('No images received.');
  if (files.length > LIMITS.maxSlides) throw new ImportError(`Too many images (max ${LIMITS.maxSlides}).`);
  const media = new MediaBag();
  const slides = files.map((f, i) => {
    const mime = sniffImage(f.buffer);
    if (!mime) throw new ImportError(`"${f.name}" is not a supported image (png, jpg, gif, webp, svg, bmp).`, 415);
    const ref = media.add(f.buffer, f.name || `image-${i + 1}.${mime.split('/')[1].replace('svg+xml', 'svg').replace('jpeg', 'jpg')}`, mime || mimeOf(f.name));
    return newSlide({
      title: String(f.title || '').slice(0, 200),
      notes: String(f.notes || '').slice(0, 20000),
      background: { type: 'color', value: background, fit: 'cover', dim: 0 },
      elements: [newElement('image', { x: 0, y: 0, w: 1920, h: 1080, z: 1, props: { src: ref, fit: 'contain' } })],
    });
  });
  return { title, slides, media: media.items, settings: { background: { type: 'color', value: background }, transition: { type: 'cut', duration: 0 } }, warnings: [] };
}

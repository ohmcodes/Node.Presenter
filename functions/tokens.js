// Token / key generation and verification.
//  token   – public, appears in every URL (/:token/live). Not secret.
//  editKey – secret, full control (editor + presenter). Stored hashed only.
//  pin     – short 6-digit code for the presenter console (navigate only, no deck edits).
import crypto from 'node:crypto';
import { customAlphabet } from 'nanoid';

const tokenAlphabet = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 10); // no 0/1/i/l/o – easy to read aloud
const keyAlphabet = customAlphabet('0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', 24);

export const newToken = () => tokenAlphabet();
export const newEditKey = () => keyAlphabet();
export const newPin = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
export const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export const isValidToken = (t) => typeof t === 'string' && /^[a-z0-9]{6,32}$/.test(t);
export const newId = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 12);

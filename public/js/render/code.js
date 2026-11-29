// Tiny language-agnostic syntax highlighter for code elements. Tokenises once with a single regex so
// the output is always escaped (no HTML from the source ever reaches the DOM unescaped).
import { escapeHtml } from './sanitize.js';

const KEYWORDS = new Set(('if else for while do return function const let var class new import export from default async await try catch finally throw '
  + 'switch case break continue def lambda pass in of is not and or None True False null true false undefined this self extends static public private '
  + 'protected void int float double string bool struct enum interface type fn mut pub use mod impl match where yield print echo SELECT FROM WHERE INSERT UPDATE DELETE JOIN')
  .split(/\s+/));

const TOKEN = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/g;

export function highlight(src, language = '') {
  const code = String(src ?? '');
  const hashComments = /^(py|python|sh|bash|shell|yaml|yml|ruby|rb|r|toml|ini|ps1|powershell)$/i.test(language) || !language;
  let out = '', last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out += escapeHtml(code.slice(last, m.index));
    last = m.index + m[0].length;
    const t = escapeHtml(m[0]);
    if (m[1]) out += (m[1].startsWith('#') && !hashComments) ? t : `<span class="tk-c">${t}</span>`;
    else if (m[2]) out += `<span class="tk-s">${t}</span>`;
    else if (m[3]) out += `<span class="tk-n">${t}</span>`;
    else if (m[4]) out += KEYWORDS.has(m[4]) ? `<span class="tk-k">${t}</span>` : `<span class="tk-f">${t}</span>`;
    else out += KEYWORDS.has(m[5]) ? `<span class="tk-k">${t}</span>` : t;
  }
  return out + escapeHtml(code.slice(last));
}

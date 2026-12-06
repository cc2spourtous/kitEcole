// Copie les bibliothèques dans site/vendor au moment du déploiement Netlify.
// Le site n'appelle alors plus aucun serveur tiers (polices, CDN).
import fs from 'node:fs'; import path from 'node:path';
const out = 'site/vendor'; fs.mkdirSync(out + '/fonts', {recursive: true});
const cp = (src, dst) => { fs.copyFileSync(src, path.join(out, dst)); console.log('✓', dst); };
cp('node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'supabase.js');
cp('node_modules/xlsx/dist/xlsx.full.min.js', 'xlsx.full.min.js');
const fonts = [['figtree', 'Figtree'], ['bricolage-grotesque', 'Bricolage Grotesque']];
let css = '';
const RANGES = {
  'latin': 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
};
for (const [pkg, fam] of fonts){
  const dir = `node_modules/@fontsource-variable/${pkg}/files`;
  let files = []; try { files = fs.readdirSync(dir); } catch(e){ console.warn('police absente', pkg); continue; }
  for (const sub of Object.keys(RANGES)){
    const f = ['full', 'wght'].map(ax => `${pkg}-${sub}-${ax}-normal.woff2`).find(n => files.includes(n));
    if (!f) continue;
    fs.copyFileSync(path.join(dir, f), path.join(out, 'fonts', f));
    css += `@font-face{font-family:'${fam}';font-style:normal;font-display:swap;font-weight:200 900;src:url(fonts/${f}) format('woff2-variations'),url(fonts/${f}) format('woff2');unicode-range:${RANGES[sub]}}\n`;
  }
}
fs.writeFileSync(path.join(out, 'fonts.css'), css); console.log('✓ fonts.css');

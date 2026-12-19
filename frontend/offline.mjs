// One self-contained reviewer page. Bundle only the synthetic experience.
import { build } from 'vite';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const result = await build({
  configFile: false,
  esbuild: { jsx: 'automatic' },
  define: { 'import.meta.env.VITE_OFFLINE': 'true' },
  build: {
    write: false, cssCodeSplit: false,
    rollupOptions: { input: 'src/reviewer/main.jsx', output: { inlineDynamicImports: true } },
  },
});
const js = result.output.find(item => item.type === 'chunk').code.replaceAll(/<\/script/gi, '<\\/script');
const css = result.output.find(item => item.fileName.endsWith('.css')).source.replace(/@import\s*(?:url\([^)]*\)|"[^"]*"|'[^']*');/g, '');
if (css.includes('@import') || !css.trimStart().startsWith(':root')) throw new Error('Unexpected offline CSS');
const digest = text => createHash('sha256').update(text).digest('base64');
const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-" +
  digest(js) + "'; style-src 'sha256-" + digest(css) + "'";
await writeFile('dist/reviewer-offline.html', `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Reviewer Demo · Offline</title>
<style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);

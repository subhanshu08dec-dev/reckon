// node scripts/build.mjs            production build in dist/
// node scripts/build.mjs --serve    dev server with rebuild on http://localhost:5173
// node scripts/build.mjs --single   one self-contained HTML file in dist/reckon.html
import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const serve = process.argv.includes('--serve'), single = process.argv.includes('--single');
const out = process.env.OUT_DIR ?? 'dist';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const hash = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 8); };
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; }).sort();

// The build id comes from the content: the same source always gives the same id, any change gives a new one.
const sources = [...walk('src'), ...walk('public'), 'index.html', 'package.json'];
const buildId = hash(...sources.flatMap((f) => [f, readFileSync(f)]));

/** The bullet points under the newest version in CHANGELOG.md. */
function notes() {
  const [, latest = ''] = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
  return [...latest.matchAll(/^- (.+)$/gm)].map((m) => m[1]);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const target = ['chrome111', 'safari16.4', 'firefox121'];
/** import code from 'worker:src/x.ts' gives the finished worker as text, so it needs no file of its own. */
const workers = { name: 'worker', setup: (b) => {
  b.onResolve({ filter: /^worker:/ }, (a) => ({ path: join(process.cwd(), a.path.slice(7)), namespace: 'worker' }));
  b.onLoad({ filter: /.*/, namespace: 'worker' }, async (a) => { const r = await build({ entryPoints: [a.path], bundle: true, write: false, minify: !serve, format: 'iife', target, logLevel: 'warning' }); return { contents: r.outputFiles[0].text, loader: 'text', watchFiles: [a.path, join(process.cwd(), 'src/core/cutout.ts')] }; });
} };
const options = {
  entryPoints: { app: 'src/main.ts' }, bundle: true, outdir: out, target, format: 'iife', minify: !serve, sourcemap: serve && 'inline',
  external: single ? [] : ['fonts/*'], loader: { '.woff2': 'dataurl' }, logLevel: 'warning', legalComments: 'none',
  define: { __VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(buildId), __SINGLE__: String(single) },
  plugins: [workers, ...(single ? [{ name: 'fonts', setup: (b) => b.onResolve({ filter: /^fonts\// }, (a) => ({ path: join(process.cwd(), 'public', a.path) })) }] : [])],
};
const page = (head, app) => readFileSync('index.html', 'utf8').replace('<!--head-->', () => head).replace('<!--app-->', () => app);
const links = (css) => `<link rel="manifest" href="manifest.webmanifest">
  <link rel="icon" href="icons/icon-192.png">
  <link rel="apple-touch-icon" href="icons/icon-192.png">
  ${['inter-regular', 'inter-medium', 'inter-semibold', 'inter-display-bold'].map((w) => `<link rel="preload" href="fonts/${w}.woff2" as="font" type="font/woff2" crossorigin>`).join('\n  ')}
  <link rel="stylesheet" href="${css}">`;

if (single) {
  await build(options);
  const css = readFileSync(join(out, 'app.css'), 'utf8'), js = readFileSync(join(out, 'app.js'), 'utf8').replaceAll('</script', '<\\/script');
  rmSync(join(out, 'app.css')); rmSync(join(out, 'app.js'));
  writeFileSync(join(out, 'reckon.html'), page(`<meta name="claude:search" content="Reckon, a mental calculation practice app. Pick addition, subtraction, multiplication or division and how many digits each number has, then answer quick four-option questions. Tracks a daily streak, a daily goal and stats. Glass controls, a glowing liquid progress tube and coloured cards. Also: mental maths trainer, arithmetic drill, times tables game.">\n  <style>${css}</style>`, `<script>${js}</script>`));
  console.log(`${out}/reckon.html`);
} else {
  cpSync('public', out, { recursive: true });
  if (serve) {
    writeFileSync(join(out, 'index.html'), page(links('app.css'), '<script src="app.js"></script>'));
    writeFileSync(join(out, 'sw.js'), ''); // no caching while developing
    writeFileSync(join(out, 'version.json'), JSON.stringify({ version, build: buildId, notes: notes() }));
    const ctx = await context(options);
    await ctx.watch();
    const { port } = await ctx.serve({ servedir: out, port: 5173 });
    console.log(`http://localhost:${port}`);
  } else {
    await build({ ...options, entryNames: '[name]-[hash]' });
    const built = readdirSync(out), js = built.find((f) => /^app-.+\.js$/.test(f)), css = built.find((f) => /^app-.+\.css$/.test(f));
    writeFileSync(join(out, 'index.html'), page(links(css), `<script src="${js}"></script>`));
    const files = walk(out).map((f) => relative(out, f).replaceAll('\\', '/')).filter((f) => !f.endsWith('.txt') && f !== 'index.html');
    await build({
      entryPoints: ['src/sw.ts'], bundle: true, outfile: join(out, 'sw.js'), target, minify: true, logLevel: 'warning',
      define: { __PRECACHE__: JSON.stringify(['./', ...files]), __CACHE__: JSON.stringify(`reckon-${buildId}`) },
    });
    // Read by "Check for updates". The service worker never caches it.
    writeFileSync(join(out, 'version.json'), JSON.stringify({ version, build: buildId, date: new Date().toISOString().slice(0, 10), notes: notes() }, null, 2));
    const kb = (f) => `${(statSync(join(out, f)).size / 1024).toFixed(0)} KB`;
    console.log(`Reckon ${version} (${buildId})  js ${kb(js)}  css ${kb(css)}`);
  }
}

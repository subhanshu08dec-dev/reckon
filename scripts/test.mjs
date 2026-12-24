// Bundles the logic tests and runs them in several time zones, because streaks depend on local midnight.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts'));
await build({
  entryPoints: files.map((f) => `tests/${f}`), bundle: true, platform: 'node', format: 'esm',
  outdir: '.cache/tests', outExtension: { '.js': '.mjs' }, logLevel: 'error',
});
let failed = false;
for (const TZ of ['Asia/Kolkata', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
  const run = spawnSync(process.execPath, ['--test', ...files.map((f) => `.cache/tests/${f.replace('.ts', '.mjs')}`)], { env: { ...process.env, TZ }, encoding: 'utf8' });
  const count = /# pass (\d+)|ℹ pass (\d+)/.exec(run.stdout);
  console.log(`${TZ}: ${run.status === 0 ? `${count?.[1] ?? count?.[2]} tests passed` : 'FAILED'}`);
  if (run.status) { failed = true; console.log(run.stdout, run.stderr); }
}
process.exit(failed ? 1 : 0);

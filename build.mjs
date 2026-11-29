import { build } from 'esbuild';
import { cpSync, mkdirSync, copyFileSync } from 'node:fs';
mkdirSync('docs', { recursive: true });
await build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: ['es2019', 'safari13'],
  outfile: 'docs/app.js', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'info',
});
copyFileSync('src/index.html', 'docs/index.html');
copyFileSync('src/style.css', 'docs/style.css');
copyFileSync('src/privacy.html', 'docs/privacy.html');
copyFileSync('assets/game.jpg', 'docs/game.jpg');

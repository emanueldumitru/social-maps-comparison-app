import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** One short name for everything in public/ that the page fetches: it changes when any of it does. */
function filesVersion() {
  const sum = createHash('sha256');
  for (const file of globSync('public/{geo/**/*.*,flags.webp}').sort()) sum.update(file).update(readFileSync(file));
  return sum.digest('hex').slice(0, 10);
}

/** Starts the downloads of the 3D engine and the world's outlines with the page, not after the first script has run.
    The outlines start in a script: Safari doesn't give a <link rel="preload"> that is still on its way to fetch(),
    and loads the file a second time. src/assets.js picks them up. */
const early = {
  name: 'early',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const chunks = Object.values(bundle ?? {}).filter((c) => c.type === 'chunk' && !c.isEntry && c.moduleIds.some((id) => /\/src\/stage\/(stage|director)\.js$/.test(id)));
      const world = bundle ? ['geo/world.bin', 'geo/sea-2k.webp'] : [];
      return [
        ...chunks.map((c) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `./${c.fileName}` }, injectTo: 'head' })),
        ...(world.length ? [{ tag: 'script', children: `window.early={};for(const f of ${JSON.stringify(world)})(early[f]=fetch('./'+f+'?v=${filesVersion()}')).catch(()=>{})`, injectTo: 'head-prepend' }] : [])
      ];
    }
  }
};

/** The page runs only its own code and talks only to its own server, whatever a source sends. */
const policy = {
  name: 'policy',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const own = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
      const content = `default-src 'none'; script-src 'self' ${own.join(' ')}; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' blob:; worker-src 'self'; base-uri 'none'; form-action 'none'`;
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }];
    }
  }
};

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [early, policy],
  define: command === 'build' ? { 'import.meta.env.VITE_FILES': JSON.stringify(filesVersion()) } : {},
  // The live figures come from server/dev.mjs: run `npm start` next to `npm run dev`.
  server: { port: 4320, host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4330' } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 }
}));

// Puts the page, geometry core and open source libraries into one offline HTML file.
import fs from 'node:fs'; import { build } from 'esbuild';
const lib = async (entry, name) => (await build({ entryPoints: [entry], bundle: true, minify: true, format: 'iife', globalName: name, write: false, legalComments: 'inline', target: 'es2022', external: ['module', 'node:*', 'fs', 'path', 'url', 'worker_threads'], define: { 'import.meta.url': '"http://localhost/"' } })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const read = f => fs.readFileSync(f, 'utf8');
const parts = { THREE: await lib('src/vendor.js', 'THREE'), FFLATE: await lib('node_modules/fflate/esm/browser.js', 'fflate'), CORE: read('src/core.js'), HANDLE: read('src/handle.js'), MANIFOLD: await lib('node_modules/manifold-3d/manifold.js', 'MANIFOLD'), WASM: fs.readFileSync('node_modules/manifold-3d/manifold.wasm').toString('base64'), APP: read('src/app.js') };
const html = read('src/page.html').replace(/\/\*INLINE (\w+)\*\//g, (_, k) => parts[k]);
fs.writeFileSync('index.html', html); console.log('index.html', (html.length / 1024).toFixed(0), 'KB');

# Clay roller maker

Turns an image into a 3D printable texture roller for clay, with an optional clip-on handle.

**Use it: https://goodlyrottenapple.github.io/clay-roller/**

Or open `index.html` in a browser. It is one offline file: images never leave your computer.

- `src/core.js` geometry (image to watertight mesh, STL and 3MF writers)
- `src/handle.js` clip-on handle and axle, sized to the roller
- `src/app.js`, `src/page.html` interface
- `npm install`, then `npm run build` rebuilds `index.html`; `npm test` checks the geometry

Uses three.js (MIT) for the 3D view, fflate (MIT) for 3MF compression and manifold-3d (Apache-2.0, WebAssembly) for the handle shapes.

MIT licensed, see `LICENSE`. Licence texts for the bundled libraries are in `THIRD-PARTY-LICENSES.txt`.

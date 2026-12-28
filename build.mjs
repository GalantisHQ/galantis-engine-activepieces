// Makes build/index.js: the piece and all it needs in one file, the way Activepieces builds its own
// pieces. Whoever installs it downloads this package and no other. Beside it come the licences of
// the code that went in, and bundled-packages.json, the list of it that is kept in this repository.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const source = process.argv[2] ?? 'src';
const out = process.argv[3] ?? 'build';
process.chdir(root);

if (source === 'src') execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', '.', '--noEmit'], { stdio: 'inherit' });
mkdirSync(out, { recursive: true });
const { metafile } = await build({
  entryPoints: [join(source, 'index.ts')],
  outfile: join(out, 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  // Activepieces knows a piece by the name of its class.
  keepNames: true,
  treeShaking: true,
  metafile: true,
  legalComments: 'none',
  // `debug` looks for this one to colour a terminal, and works without it. Left in, it would be the one
  // package the piece still asks for.
  plugins: [{
    name: 'no-supports-color',
    setup({ onResolve, onLoad }) {
      onResolve({ filter: /^supports-color$/ }, ({ path }) => ({ path, namespace: 'left-out' }));
      onLoad({ filter: /.*/, namespace: 'left-out' }, () => ({ contents: 'module.exports = undefined;' }));
    },
  }],
  logLevel: 'warning',
});

/** The packages whose code is in the file. Only a file that gave bytes counts. */
const [{ inputs }] = Object.values(metafile.outputs);
const folders = new Set(
  Object.entries(inputs)
    .filter(([file, { bytesInOutput }]) => bytesInOutput > 0 && file.includes('node_modules/'))
    .map(([file]) => file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)[1]),
);
const packages = [...folders].sort().map((folder) => {
  const { name, version, license = null } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  // The packages of Activepieces name no licence. Their repository does: MIT outside its folders `ee`.
  if (name.startsWith('@activepieces/')) return { name, version, license: 'MIT', text: readFileSync('licences/activepieces.txt', 'utf8').trim() };
  const file = readdirSync(folder).find((one) => /^(licen[cs]e|copying)/i.test(one));
  return { name, version, license, text: file ? readFileSync(join(folder, file), 'utf8').trim() : null };
});
writeFileSync(
  join(out, 'THIRD-PARTY-LICENSES.txt'),
  `This file holds the licences of the packages whose code is in index.js.\n\n${packages
    .map(({ name, version, license, text }) => `${name} ${version} (${license})\n${'-'.repeat(60)}\n${text ?? `Its package holds no text of its licence: ${license}.`}`)
    .join('\n\n\n')}\n`,
);
writeFileSync(join(source === 'src' ? root : out, 'bundled-packages.json'), `${JSON.stringify(packages.map(({ name, version, license }) => ({ name, version, license })), null, 2)}\n`);

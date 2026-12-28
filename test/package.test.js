'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmdirSync, unlinkSync } = require('node:fs');
const { createServer: createProxy } = require('node:http');
const { createServer } = require('node:https');
const { connect } = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

// As Activepieces does it: the file of `main` is loaded, and the piece is what it exports.
const { galantisEngine: piece } = require('..');
const { lead, step } = require('./world');

test('loads from its own package, with a name, a mark and steps that agents can read', () => {
  const { actions, triggers, ...meta } = piece.metadata();
  assert.deepEqual([meta.displayName, meta.authors, meta.categories, meta.contextInfo.version], ['Galantis Engine', ['Galantis'], ['COMMUNICATION'], '2']);
  assert.match(meta.logoUrl, /^https:\/\/www\.galantis\.com\/engine\/.+\.png$/);
  assert.deepEqual([Object.keys(actions).length, Object.keys(triggers).length], [7, 3]);
  for (const one of [...Object.values(actions), ...Object.values(triggers)]) {
    assert.match(one.description, /^[A-Z].+\.$/);
    if (one.audience === 'both') assert.ok(one.aiMetadata.description.length > 20, one.name);
  }
});

test('is one file that asks for no other package, and names the licence of each that is in it', () => {
  const root = join(__dirname, '..');
  const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.deepEqual([own.dependencies, own.peerDependencies, own.optionalDependencies], [undefined, undefined, undefined]);
  const code = readFileSync(join(root, 'build/index.js'), 'utf8');
  const { builtinModules } = require('node:module');
  const asked = [...code.matchAll(/\brequire\("([^"]+)"\)/g)].map(([, name]) => name);
  assert.ok(asked.length > 0);
  for (const name of asked) assert.ok(name.startsWith('node:') || builtinModules.includes(name), name);
  assert.ok(!code.includes('/' + 'Users/'));
  assert.equal(piece.constructor.name, 'Piece'); // So Activepieces finds the piece in what the file exports.
  const kept = JSON.parse(readFileSync(join(root, 'bundled-packages.json'), 'utf8'));
  const licences = readFileSync(join(root, 'build/THIRD-PARTY-LICENSES.txt'), 'utf8');
  for (const { name, version, license } of kept) {
    assert.ok(licences.includes(`${name} ${version} (${license})`), name);
    assert.match(license, /^(MIT|Apache-2\.0|ISC|0BSD|BSD-[23]-Clause)$/, name);
  }
  assert.ok(!kept.some(({ name }) => name === '@activepieces/pieces-common' || name === 'expr-eval'));
});

test('the texts of the forms keep to plain words', () => {
  const words = JSON.stringify(piece.metadata());
  for (const no of ['—', '·', '!', 'seamless', 'effortless', 'robust', 'powerful', 'leverage', 'simply']) assert.ok(!words.toLowerCase().includes(no), no);
});

/** Runs a send and gives its error, with what was written to the log meanwhile. */
const fail = async (t) => {
  const written = [];
  for (const name of ['log', 'warn', 'error']) t.mock.method(console, name, (...words) => written.push(words.map(String).join(' ')));
  const error = await step('send_whatsapp_text', { to: '+12025550123', text: 'It leaves today.' }).then(() => null, (one) => one);
  t.mock.restoreAll();
  return { error, written };
};
const listen = (t, server) => new Promise((resolve) => {
  t.after(() => (server.closeAllConnections?.(), server.close()));
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const SILENT =
  "Galantis Engine did not answer, so this may be done already. In Runs, choose Retry, 'From failed step': that does nothing twice. 'On latest version', Test Step and a new run do it again, unless 'Reference' is filled in.";

test('says that no answer came, and keeps the message out of the log', async (t) => {
  lead('http://127.0.0.1:9');
  const { error, written } = await fail(t);
  assert.equal(error.message, SILENT);
  assert.deepEqual(written, []);
});

test('gives the key to no server with a certificate that nobody vouches for, also behind a proxy', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'piece-'));
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  t.after(() => (unlinkSync(key), unlinkSync(cert), rmdirSync(folder)));
  const seen = [];
  const port = await listen(t, createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (request, response) => {
    seen.push(request.headers.authorization);
    response.end('{}');
  }));
  let tunnels = 0;
  const proxy = createProxy().on('connect', (_, socket) => {
    tunnels += 1;
    const out = connect(port, '127.0.0.1', () => socket.write('HTTP/1.1 200 OK\r\n\r\n'));
    out.pipe(socket).pipe(out);
    for (const one of [out, socket]) one.on('error', () => undefined);
    t.after(() => (out.destroy(), socket.destroy()));
  });
  const through = await listen(t, proxy);
  // The client of Activepieces does this to the whole process, and another piece may have used it before ours.
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  t.after(() => delete process.env.NODE_TLS_REJECT_UNAUTHORIZED);
  lead(`https://localhost:${port}`);
  assert.equal((await fail(t)).error.message, SILENT);
  process.env.HTTPS_PROXY = `http://127.0.0.1:${through}`;
  t.after(() => delete process.env.HTTPS_PROXY);
  assert.equal((await fail(t)).error.message, SILENT);
  assert.equal(tunnels, 1);
  assert.deepEqual(seen, []);
});

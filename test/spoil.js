'use strict';

// Breaks one rule of the piece at a time, in a copy, and holds that the test of that rule turns red.
const { spawnSync } = require('node:child_process');
const { cpSync, existsSync, readFileSync, symlinkSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const copy = join(root, '.spoil');
/** The file, the words that hold the rule, what takes their place, and the test that has to see it. */
const SPOILS = [
  ['lib/common/send.ts', "['run', context.run.id, sorted(body)]", "['run', Math.random()]", 'a repeat of the step in the same run sends nothing twice, and another run sends'],
  ['lib/common/send.ts', "['run', context.run.id, sorted(body)]", "['run', sorted(body)]", 'a repeat of the step in the same run sends nothing twice, and another run sends'],
  ['lib/common/send.ts', "['reference', body.to, String(reference)]", "['reference', String(reference)]", 'with a reference, another run is the same message to this person'],
  ['lib/common/send.ts', "['about', about]", "['about', about, context.run.id]", 'answers an email in its own conversation, once'],
  ['lib/common/send.ts', "result.status === 'refused' &&", 'false &&', 'a refused message stops the step with the reason, or goes on when asked'],
  ['lib/common/send.ts', '!file?.data?.length', '!file', 'sends nothing without words, with a wrong time or with a file that is not there'],
  ['lib/common/webhook.ts', 'secret: made.secret }', "secret: '' }", 'message_delivered: makes one endpoint, keeps its secret, and takes it away'],
  ['lib/common/webhook.ts', '    allow: [404],\n', '', 'an endpoint that is gone already is fine, and another fault is said'],
  ['lib/common/webhook.ts', 'if (!isSigned(payload, raw, secret)) return undefined;', '', 'starts on nothing that is not signed by us, was changed, is too old or is another event'],
  ['lib/common/webhook.ts', '> TOLERANCE', '> Infinity', 'starts on nothing that is not signed by us, was changed, is too old or is another event'],
  ['lib/common/webhook.ts', 'event = await call<Event>(auth.secret_text, { path: `/events/${id}`, allow: [404] });', 'event = { id, ...(payload as any).body };', 'message_delivered: without a raw body, reads the event back from the API'],
  ['lib/common/webhook.ts', '[...seen, id]', 'seen', 'message_delivered: starts once on its event, with the fields of its sample'],
  ['lib/triggers/message-received.ts', 'if (rest.automatic && wants.automatic_too !== true) return undefined;', '', 'an out of office reply starts nothing unless asked, and the wishes of the form hold'],
  ['lib/actions/reply-to-email.ts', 'isAutomatic(received) &&', 'false &&', 'gives no answer to a program, to WhatsApp or to nobody'],
  ['lib/common/client.ts', "plain(error.fix, once) ?? 'Try again later.'", "'Try again later.'", '400: gives the words of the API, with what to do'],
  ['lib/common/client.ts', 'plain(error.fix, once)', 'error.fix', 'what the API says to a program is said in the words of the step'],
  ['lib/common/client.ts', "  [/ The same Idempotency-Key may be used\\./g, ''],\n", '', 'names no header and no operation of the API'],
  ['lib/common/client.ts', '  if (status >= 500 && request.once) throw new Refusal(faultOf(status), status);\n', '', 'a fault on our side may hide a message that is on its way, and says how to go on'],
  ['lib/common/send.ts', 'name?.trim() || file.filename', 'file.filename', 'gives a file the name that was asked for'],
  ['lib/triggers/message-events.ts', 'if (events.length === 0) return', 'if (false) return', 'a test of a trigger before anything came in gives an example, and says that it is one'],
  ['lib/triggers/message-events.ts', "{ bounce: 'permanent', bounced_at: AT }", '{}', 'email_bounced: starts once on its event, with the fields of its sample'],
  ['lib/common/client.ts', "detail?.rule === 'recipient_single'", 'false', 'what the API says to a program is said in the words of the step'],
  ['lib/common/client.ts', "  [/; the same Idempotency-Key still works/g, ''],\n", '', 'names no header and no operation of the API'],
  ['lib/triggers/message-received.ts', 'found.length > 0 ? found :', 'true ? found :', 'a test of a trigger before anything came in gives an example, and says that it is one'],
  ['lib/common/client.ts', '|| turn >= WAITS', '|| turn >= 0', 'waits as long as the API asks and sends under the same key, and not for ever'],
  ['lib/common/client.ts', 'request.once ? MAYBE_DONE : NO_ANSWER', 'NO_ANSWER', 'says that no answer came, and keeps the message out of the log'],
  ['lib/common/props.ts', 'sendAt = Property.ShortText(', 'sendAt = Property.DateTime(', 'a time that is not read for certain sends nothing'],
  ['lib/common/webhook.ts', "detail?.rule === 'limit_reached'", 'false', 'a project with no room for one more endpoint is told what to turn off'],
  ['lib/common/client.ts', 'config.httpsAgent.options.rejectUnauthorized = true;', '', 'gives the key to no server with a certificate that nobody vouches for, also behind a proxy'],
  ['lib/common/client.ts', '      throw new Error(noAnswer);', '      throw _;', 'says that no answer came, and keeps the message out of the log'],
  ['lib/actions/custom-api-call.ts', "if (!/^\\/[^/]/.test(path))", 'if (!path)', 'the free call reaches our API alone, and is made once in a run'],
  ['lib/actions/send-whatsapp-template.ts', "query: { status: 'approved' }", "query: { status: 'approved', limit: '200' }", 'sends a WhatsApp template with the values it asks for'],
  ['lib/common/props.ts', "data.filter(({ state }) => state === 'live')", 'data', 'lists the numbers a message can leave from, and marks the default one'],
  ['lib/common/props.ts', "one.default ? ' (default)' : ''", "''", 'lists the numbers a message can leave from, and marks the default one'],
  ['lib/common/props.ts', 'error.status === 403', 'false', 'says where to connect a number, and which right a key misses'],
  ['lib/common/props.ts', 'live.length === 0', 'false', 'says where to connect a number, and which right a key misses'],
];

const write = (file, source) => {
  writeFileSync(join(copy, 'src', file), source);
  const { status, stderr } = spawnSync(process.execPath, [join(root, 'build.mjs'), join(copy, 'src'), join(copy, 'build')], { encoding: 'utf8' });
  if (status !== 0) throw new Error(stderr);
};
/** The names of the tests that failed, and how many passed. */
const run = () => {
  const { stdout } = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', 'test/*.test.js'], { cwd: copy, encoding: 'utf8' });
  const names = (mark) => [...stdout.matchAll(new RegExp(`^${mark} \\d+ - (.*)$`, 'gm'))].map(([, name]) => name.replace(/\\(.)/g, '$1'));
  return { red: names('not ok'), green: names('ok').length };
};

for (const name of ['src', 'build', 'test', 'package.json', 'bundled-packages.json']) cpSync(join(root, name), join(copy, name), { recursive: true });
if (!existsSync(join(copy, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'));

const whole = run();
if (whole.red.length > 0 || whole.green === 0) throw new Error(`Not green before the first spoil: ${whole.red.join(', ')}`);
let missed = 0;
for (const [file, from, to, expected] of SPOILS) {
  const source = readFileSync(join(root, 'src', file), 'utf8');
  if (source.split(from).length !== 2) throw new Error(`${file} does not hold this once: ${from}`);
  write(file, source.replace(from, () => to));
  const { red, green } = run();
  write(file, source);
  const seen = red.includes(expected) && green > 0;
  if (!seen) missed += 1;
  console.log(`${seen ? 'seen  ' : 'MISSED'} ${file}: ${from.trim().slice(0, 60)} (${red.length} red, ${green} green)`);
}
console.log(missed ? `${missed} missed` : `All ${SPOILS.length} seen.`);
process.exitCode = missed ? 1 : 0;

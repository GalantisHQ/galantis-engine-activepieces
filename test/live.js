'use strict';

// The piece against the real API, on a test environment, with a sandbox key. Not part of `npm test`.
//   GALANTIS_TEST_API=https://<host of a test environment> GALANTIS_TEST_KEY=... npm run live
// It stops before the first send when the key is not a sandbox key, writes only to the sandbox's own
// recipients, takes its webhook endpoint away again, and never prints the key.
const { ORIGIN, lead, piece, step, storeOf, trigger } = require('./world');

const key = process.env.GALANTIS_TEST_KEY;
if (!process.env.GALANTIS_TEST_API) throw new Error('Set GALANTIS_TEST_API to the address of a test environment.');
const base = new URL(process.env.GALANTIS_TEST_API);
if (!key) throw new Error('Set GALANTIS_TEST_KEY to a sandbox key of a test environment.');
if (base.origin === ORIGIN || (/(^|\.)galantis\.com$/.test(base.hostname) && !/(^|-|\.)(dev|staging)\./.test(base.hostname))) {
  throw new Error('This is an address of production. Name a test environment.');
}
if (base.protocol !== 'https:' && base.hostname !== '127.0.0.1') throw new Error('The key goes over https alone.');
lead(base.origin);

const stamp = `live-${Date.now()}`;
const run = (name, input = {}) => step(name, input, { key, run: stamp });
let red = 0;
const said = (error) => String(error?.message ?? error).replaceAll(key, '(key)').slice(0, 400);
const hold = async (name, work) => {
  try {
    console.log(`green  ${name}: ${(await work()) || 'ok'}`);
  } catch (error) {
    red += 1;
    console.log(`RED    ${name}: ${said(error)}`);
  }
};
const must = (yes, words) => {
  if (!yes) throw new Error(words);
};
const email = (to, more = {}) =>
  run('send_email', { to, subject: `Activepieces live check ${stamp}`, text: 'A check of the Activepieces piece.', category: 'transactional', ...more });

(async () => {
  const account = await piece.auth.validate({ auth: key });
  const mode = account.valid && (await run('custom_api_call', { method: 'GET', path: '/auth/credential' })).body.environment;
  if (mode !== 'sandbox') {
    console.log(`RED    connect: ${account.valid ? `the key is for '${mode}', and this check sends only with a sandbox key` : said(account.error)}`);
    process.exitCode = 1;
    return;
  }
  console.log('green  connect: a sandbox key');

  let sent;
  await hold('send an email', async () => {
    sent = await email('delivered@test.galantisemail.com');
    must(sent.id && sent.status, `no id or status in ${JSON.stringify(sent)}`);
    return `${sent.id} ${sent.status}`;
  });
  await hold('the same step again sends nothing new', async () => {
    const again = await email('delivered@test.galantisemail.com');
    must(sent && again.id === sent.id, `a second message ${again.id}`);
  });
  await hold('a refused address stops the step, with the reason', async () => {
    const error = await email('suppressed@test.galantisemail.com').then(() => null, (one) => one);
    must(error, 'the step went on');
    return said(error).slice(0, 160);
  });
  await hold('a WhatsApp text', async () => (await run('send_whatsapp_text', { to: 'wa:delivered', text: 'A check of the Activepieces piece.' })).status);
  await hold('find the message', async () => {
    must(sent, 'nothing was sent');
    const { messages } = await run('find_message', { message_id: sent.id });
    must(messages[0]?.id === sent.id, 'it was not found');
    return messages[0].status;
  });
  await hold('find a received message', async () => `found: ${(await run('find_received_message', { from: 'delivered@test.galantisemail.com' })).found}`);
  await hold('the approved templates', async () => {
    const { options } = await piece.getAction('send_whatsapp_template').props.template.options({ auth: { secret_text: key } });
    return `${options.length} given`;
  });
  for (const name of Object.keys(piece.triggers())) {
    await hold(`examples of ${name}`, async () => `${(await trigger(name, 'test', { key })).length} given`);
  }
  await hold('a webhook endpoint, made and taken away', async () => {
    const store = storeOf();
    const flow = { store, key, webhookUrl: `https://example.com/activepieces-${stamp}` };
    await trigger('message_delivered', 'onEnable', flow);
    must((await store.get('galantis_endpoint')).secret, 'no secret came back');
    await trigger('message_delivered', 'onDisable', flow);
    must(store.kept.size === 0, 'the store still holds it');
  });
  console.log(red ? `${red} red` : 'All green. Not in here: a signed event that arrives, a reply to a received email and a WhatsApp template.');
  process.exitCode = red ? 1 : 0;
})();

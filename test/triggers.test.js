'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { HOOK, ID, answerOf, api, contract, delivery, piece, received, refusal, sample, storeOf, timeline, trigger } = require('./world');

const issued = (secret = 'whsec_1', id = ID.endpoint) => ({
  status: 201,
  body: { secret, endpoint: sample(contract.$defs.WebhookEndpoint, { id, url: HOOK, event_names: ['message.delivered'] }) },
});
const at = '2026-12-25T10:00:00Z';
const mail = { message_id: ID.message, channel: 'email', tags: [{ name: 'order', value: '1001' }] };
const answer = { channel: 'email', received_mail_id: ID.received, route_id: ID.other, answers_message_id: ID.message };

/** Per trigger: an event that starts it, as the API sends it. */
const EVENTS = {
  message_received: ['message.received', answer, 3],
  message_delivered: ['message.delivered', { ...mail, delivered_at: at }, 2],
  email_bounced: ['message.bounced', { ...mail, bounce: 'permanent', bounced_at: at }, 1],
};
const reads = {
  showMessageTimeline: () => timeline({ tags: [{ name: 'order', value: '1001' }] }),
  showReceivedMessage: () => ({ body: received() }),
};
const eventOf = (name, data, version, more = {}) =>
  sample(contract.$defs.Event, { id: ID.event, name, version, occurred_at: '2026-12-25T10:00:04Z', contact_id: null, data, ...more });
/** The store of a flow that is on. */
const on = async () => {
  const store = storeOf();
  await store.put('galantis_endpoint', { id: ID.endpoint, secret: 'whsec_1' });
  return store;
};

assert.deepEqual(Object.keys(EVENTS), Object.keys(piece.triggers()));
/** Each field a next step can choose, as `message.reason`. The names of the labels are of the person. */
const fieldsOf = (value, path = '') =>
  value === null || typeof value !== 'object' || path.endsWith('labels.')
    ? [path.slice(0, -1)]
    : Object.entries(value).flatMap(([name, one]) => fieldsOf(one, `${path}${name}.`));
for (const [name, [event, data, version]] of Object.entries(EVENTS)) {
  test(`${name}: makes one endpoint, keeps its secret, and takes it away`, async (t) => {
    const { calls } = await api(t, { createWebhookEndpoint: () => issued(), deleteWebhookEndpoint: () => ({ status: 204 }) });
    const store = storeOf();
    await trigger(name, 'onEnable', { store });
    assert.deepEqual(calls.map((one) => [one.name, one.body.url, one.body.event_names]), [['createWebhookEndpoint', HOOK, [event]]]);
    assert.deepEqual(await store.get('galantis_endpoint'), { id: ID.endpoint, secret: 'whsec_1' });
    await trigger(name, 'onDisable', { store });
    assert.deepEqual(calls.slice(1).map((one) => [one.name, one.id]), [['deleteWebhookEndpoint', ID.endpoint]]);
    assert.equal(store.kept.size, 0);
  });

  test(`${name}: starts once on its event, with the fields of its sample`, async (t) => {
    await api(t, reads);
    const store = await on();
    const payload = delivery(event, data, { version });
    const [item, ...more] = await trigger(name, 'run', { store, payload });
    assert.equal(more.length, 0);
    assert.equal(item.event_id, ID.event);
    assert.deepEqual(fieldsOf(piece.getTrigger(name).sampleData).sort(), fieldsOf(item).sort());
    assert.deepEqual(await trigger(name, 'run', { store, payload }), []);
    assert.equal((await trigger(name, 'run', { store, payload: delivery(event, data, { version, id: ID.other }) })).length, 1);
  });

  test(`${name}: without a raw body, reads the event back from the API`, async (t) => {
    let stored = { body: eventOf(event, data, version) };
    const { calls } = await api(t, { ...reads, showEvent: () => stored });
    const payload = { ...delivery(event, data, { version }), rawBody: undefined, body: { event, data: { message_id: 'made up' } } };
    const [item] = await trigger(name, 'run', { store: await on(), payload });
    const [live] = await trigger(name, 'run', { store: await on(), payload: delivery(event, data, { version }) });
    assert.deepEqual(item, live);
    assert.deepEqual([calls[0].name, calls[0].id], ['showEvent', ID.event]);
    stored = refusal(404, 'not_found', 'There is no such event.', 'Check the ID.');
    assert.deepEqual(await trigger(name, 'run', { store: await on(), payload }), []);
  });

  test(`${name}: the test in the builder shows a past event with the same fields`, async (t) => {
    const { calls } = await api(t, { ...reads, listEvents: () => ({ body: sample(answerOf('listEvents'), { data: [eventOf(event, data, version)], meta: { next_cursor: null } }) }) });
    const [example] = await trigger(name, 'test');
    const [live] = await trigger(name, 'run', { store: await on(), payload: delivery(event, data, { version }) });
    assert.deepEqual(example, live);
    assert.equal(calls[0].query.name, event);
  });
}

test('a test of a trigger before anything came in gives an example, and says that it is one', async (t) => {
  await api(t, { listEvents: () => ({ body: { data: [], meta: { next_cursor: null } } }) });
  for (const [name, words] of [
    ['message_received', ({ text }) => text],
    ['message_delivered', ({ message }) => message.subject],
    ['email_bounced', ({ message }) => message.subject],
  ]) {
    const items = await trigger(name, 'test');
    assert.equal(items.length, 1);
    assert.match(words(items[0]), /^An example, because no /);
    assert.deepEqual(Object.keys(items[0]), Object.keys(piece.getTrigger(name).sampleData));
  }
});

test('an endpoint that is gone already is fine, and another fault is said', async (t) => {
  let gone = refusal(404, 'not_found', 'There is no such endpoint.', 'Check the ID.');
  await api(t, { deleteWebhookEndpoint: () => gone });
  const store = await on();
  await trigger('message_delivered', 'onDisable', { store });
  assert.equal(store.kept.size, 0);
  gone = refusal(503, 'service_unavailable', 'The service is busy.', 'Try again in a minute.');
  const kept = await on();
  await assert.rejects(trigger('message_delivered', 'onDisable', { store: kept }), /The service is busy/);
  assert.equal(kept.kept.size, 1);
});

test('an address that has an endpoint already gets a new one, with a secret we know', async (t) => {
  const taken = refusal(422, 'validation_failed', 'A field is wrong.', 'Change it.', [
    { pointer: '/url', rule: 'webhook_url_already_registered', message: 'This address has an endpoint.', subject: ID.other },
  ]);
  const { calls } = await api(t, { createWebhookEndpoint: (_, time) => (time === 1 ? taken : issued('whsec_2')), deleteWebhookEndpoint: () => ({ status: 204 }) });
  const store = storeOf();
  await trigger('message_delivered', 'onEnable', { store });
  assert.deepEqual(calls.map((one) => [one.name, one.id]), [['createWebhookEndpoint', undefined], ['deleteWebhookEndpoint', ID.other], ['createWebhookEndpoint', undefined]]);
  assert.notEqual(calls[0].key, calls[2].key);
  assert.equal((await store.get('galantis_endpoint')).secret, 'whsec_2');
});

test('a key that may not make an endpoint leaves the flow off, with the reason', async (t) => {
  await api(t, { createWebhookEndpoint: () => refusal(403, 'forbidden', 'This key can only send.', 'Use a key with full access.') });
  const store = storeOf();
  await assert.rejects(trigger('message_delivered', 'onEnable', { store }), /^Error: This key can only send\. Use a key with full access\./);
  assert.equal(store.kept.size, 0);
});

test('starts on nothing that is not signed by us, was changed, is too old or is another event', async (t) => {
  const { calls } = await api(t, reads);
  const [event, data, version] = EVENTS.message_delivered;
  const good = delivery(event, data, { version });
  const now = Math.floor(Date.now() / 1000);
  const wrong = [
    delivery(event, data, { version, secret: 'whsec_2' }),
    delivery(event, data, { version, time: now - 24 * 3600 - 5 }),
    delivery(event, data, { version, rawBody: `${good.rawBody} ` }),
    { ...good, headers: { ...good.headers, 'galantis-signature': '' } },
    { ...good, headers: { ...good.headers, 'galantis-signature': 'v1=00' } },
    { ...good, headers: { ...good.headers, 'galantis-delivery-id': ID.other } },
    { ...good, headers: {} },
    delivery(...EVENTS.email_bounced.slice(0, 2)),
  ];
  for (const payload of wrong) assert.deepEqual(await trigger('message_delivered', 'run', { store: await on(), payload }), []);
  assert.deepEqual(await trigger('message_delivered', 'run', { store: storeOf(), payload: good }), []);
  assert.equal(calls.length, 0);
  const late = delivery(event, data, { version, time: now - 23 * 3600 });
  assert.equal((await trigger('message_delivered', 'run', { store: await on(), payload: late })).length, 1);
});

test('knows a repeat by the ID that is signed, whatever the header says', async (t) => {
  await api(t, reads);
  const [event, data, version] = EVENTS.message_delivered;
  const store = await on();
  const signed = { ...data, event_id: ID.event };
  const [item] = await trigger('message_delivered', 'run', { store, payload: delivery(event, signed, { version, id: ID.other }) });
  assert.equal(item.event_id, ID.event);
  assert.deepEqual(await trigger('message_delivered', 'run', { store, payload: delivery(event, signed, { version, id: ID.received }) }), []);
});

test('takes one of two signatures while a new secret takes over, and a raw body as bytes', async (t) => {
  await api(t, reads);
  const [event, data, version] = EVENTS.message_delivered;
  const payload = delivery(event, data, { version });
  const [time, hash] = payload.headers['galantis-signature'].split(',');
  payload.headers = { ...payload.headers, 'galantis-signature': `${time},v1=${'0'.repeat(64)},${hash}` };
  payload.rawBody = Buffer.from(payload.rawBody);
  assert.equal((await trigger('message_delivered', 'run', { store: await on(), payload })).length, 1);
});

test('an event that could not be read starts the flow on the next delivery', async (t) => {
  let busy = true;
  await api(t, { showReceivedMessage: () => (busy ? refusal(503, 'service_unavailable', 'The service is busy.', 'Try again in a minute.') : { body: received() }) });
  const store = await on();
  const payload = delivery('message.received', answer, { version: 3 });
  await assert.rejects(trigger('message_received', 'run', { store, payload }), /The service is busy/);
  busy = false;
  assert.equal((await trigger('message_received', 'run', { store, payload })).length, 1);
});

test('an out of office reply starts nothing unless asked, and the wishes of the form hold', async (t) => {
  let mailed = received({ headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }] });
  await api(t, { showReceivedMessage: () => ({ body: mailed }) });
  const go = async (propsValue, data = answer) => (await trigger('message_received', 'run', { store: await on(), propsValue, payload: delivery('message.received', data, { version: 3 }) })).length;
  assert.equal(await go({}), 0);
  assert.equal(await go({ automatic_too: true }), 1);
  mailed = received({ in_reply_to: null });
  const { answers_message_id: _, ...first } = answer;
  assert.equal(await go({}, first), 1);
  assert.equal(await go({ only_answers: true }, first), 0);
  assert.equal(await go({ only_answers: true }), 1);
  assert.equal(await go({ channel: 'whatsapp' }), 0);
  assert.equal(await go({ channel: 'email' }), 1);
});

test('a WhatsApp message comes with its words and who wrote them', async (t) => {
  const data = { raw_type: 'text', type: 'text', content: { body: 'Is it on its way?' }, message_timestamp: 1798192800 };
  const identity = { ...sample(contract.$defs.ContactIdentity), type: 'whatsapp_phone', is_active: true, normalized_value: '+12025550123' };
  await api(t, {
    showEvent: () => ({ body: eventOf('message.received', data, 2, { contact_id: ID.contact }) }),
    showContact: () => ({ body: sample(contract.$defs.ContactDetail, { id: ID.contact, display_name: 'Ada', identities: [identity] }) }),
  });
  const [item] = await trigger('message_received', 'run', { store: await on(), propsValue: { only_answers: true }, payload: delivery('message.received', data, { version: 2 }) });
  assert.deepEqual([item.channel, item.from, item.from_name, item.text], ['whatsapp', '+12025550123', 'Ada', 'Is it on its way?']);
});

test('a project with no room for one more endpoint is told what to turn off', async (t) => {
  const full = refusal(403, 'forbidden', 'x', 'x', [{ pointer: '', rule: 'limit_reached', message: 'x', subject: 'engine.webhook_endpoints', limit: 1, current: 1 }]);
  full.body.error.plan_url = 'https://console.engine.galantis.com/plan?project=1';
  await api(t, { createWebhookEndpoint: () => full });
  await assert.rejects(trigger('message_delivered', 'onEnable'), /^Error: Turn off another flow that starts on Galantis Engine, or take a larger plan at https:\/\/console\.engine\.galantis\.com\/plan\?project=1\. .* 1 of the 1 /);
});

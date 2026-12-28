'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ApFile, ID, answerOf, api, contract, piece, queued, received, refusal, sample, sent, step, timeline } = require('./world');

const email = { to: 'ada@example.com', subject: 'Your order 1001 is packed', text: 'Your order leaves today.', category: 'transactional' };
const auth = { type: 'SECRET_TEXT', secret_text: 'test-key' };
const refused = queued({
  status: 'refused',
  decision: { admitted: false, gate: 'suppression', reason: 'recipient_suppressed', fix: 'Ask the person for another address.', docs_url: null, plan_url: null, country: null },
});
const placeholder = (picked, label, more = {}) => ({ token: '1', label, picked, ...more });
const template = {
  id: ID.template, name: 'order_packed', language: 'en', category: 'utility', status: 'approved',
  header_placeholder: placeholder('send.shop', 'Shop'),
  placeholders: [placeholder('send.order', 'Order'), placeholder('send.day', 'Day', { fallback: 'today' }), placeholder('contact.first_name', 'First name'), placeholder('send.shop', 'Shop')],
};
const templates = {
  listTemplates: () => ({ body: sample(answerOf('listTemplates'), { data: [sample(contract.$defs.TemplateSummary, { id: ID.template, name: 'order_packed', language: 'en', status: 'approved' })] }) }),
  showTemplate: () => ({ body: sample(contract.$defs.TemplateDetail, template) }),
};

test('connects with a key that works, and says in the words of the API why another does not', async (t) => {
  let answer = { body: sample(answerOf('getCurrentCredential')) };
  await api(t, { getCurrentCredential: () => answer });
  assert.deepEqual(await piece.auth.validate({ auth: ' test-key\n' }), { valid: true });
  answer = refusal(401, 'unauthenticated', 'The API key is not valid.', 'Check the key in the console.');
  const said = await piece.auth.validate({ auth: 'test-key' });
  assert.equal(said.valid, false);
  assert.match(said.error, /^Galantis Engine does not know this key, or it was deleted\. Copy a key that works from https:\/\/console\.engine\.galantis\.com\/api-keys/);
});

test('sends an email with all that the form takes', async (t) => {
  const { calls } = await api(t, { sendMessage: () => queued() });
  const result = await step('send_email', {
    ...email, html: '<p>Your order leaves today.</p>', from: 'Your Shop <orders@news.yourshop.com>', reply_to: '', labels: { order: 1001 },
    send_at: '2027-01-04T10:00:00.000+01:00', attachments: [{ file: new ApFile('invoice 1001.pdf', Buffer.from('%PDF'), 'pdf') }],
  });
  assert.deepEqual(result, { id: ID.message, status: 'queued', channel: 'email', to: 'ada@example.com', reason: null, fix: null });
  assert.deepEqual(calls[0].body, {
    ...email, channel: 'email', html: '<p>Your order leaves today.</p>', from: 'Your Shop <orders@news.yourshop.com>',
    tags: [{ name: 'order', value: '1001' }], attachments: [{ filename: 'invoice 1001.pdf', content: 'JVBERg==' }], scheduled_at: '2027-01-04T09:00:00Z',
  });
});

test('gives a file the name that was asked for', async (t) => {
  const { calls } = await api(t, { sendMessage: () => queued() });
  const file = new ApFile('unknown.txt', Buffer.from('%PDF'), 'txt');
  await step('send_email', { ...email, attachments: [{ file, name: ' invoice-1001.pdf ' }, { file, name: '' }] });
  assert.deepEqual(calls[0].body.attachments.map(({ filename }) => filename), ['invoice-1001.pdf', 'unknown.txt']);
});

test('sends nothing without words, with a wrong time or with a file that is not there', async (t) => {
  const { calls } = await api(t, {});
  await assert.rejects(step('send_email', { ...email, text: '' }), /Fill in 'Text', 'HTML' or both/);
  await assert.rejects(step('send_email', { ...email, send_at: 'tomorrow' }), /'Send At' is not a time/);
  for (const file of [null, undefined, new ApFile('empty.pdf', Buffer.alloc(0), 'pdf')]) {
    await assert.rejects(step('send_email', { ...email, attachments: [{ file }] }), /'Attachments' names a file that is empty/);
  }
  assert.equal(calls.length, 0);
});

test('a repeat of the step in the same run sends nothing twice, and another run sends', async (t) => {
  const known = new Map();
  const { calls } = await api(t, {
    sendMessage: ({ key }) => {
      if (!known.has(key)) known.set(key, `0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4b${10 + known.size}`);
      return queued({ id: known.get(key) });
    },
  });
  const first = await step('send_email', email);
  const again = await step('send_email', { category: email.category, text: email.text, subject: email.subject, to: email.to });
  assert.equal(again.id, first.id);
  const others = [
    await step('send_email', email, { run: 'run-2' }),
    await step('send_email', email, { at: 'step_2' }),
    await step('send_email', email, { flow: 'flow-2' }),
    await step('send_email', { ...email, text: 'Your order leaves tomorrow.' }),
    await step('send_email', { ...email, to: 'grace@example.com' }),
  ];
  assert.equal(new Set([first, ...others].map((one) => one.id)).size, 6);
  assert.ok(calls.every(({ key }) => /^activepieces-[0-9a-f]{40}$/.test(key)));
});

const NUMBERS = [
  { id: ID.other, address: '+31 6 12345678', display_name: 'Your Shop', state: 'live', default: true },
  { id: ID.message, address: '+32 470 12 34 56', display_name: null, state: 'live', default: false },
  { id: ID.received, address: '+1 202 555 0123', display_name: 'Old', state: 'not_live', default: false },
].map((one) => ({ channel: 'whatsapp', ...one }));
const numbersOf = (name, auth = { type: 'SECRET_TEXT', secret_text: 'test-key' }) => piece.getAction(name).props.sending_number.options({ auth });

test('lists the numbers a message can leave from, and marks the default one', async (t) => {
  const { calls } = await api(t, { listSendingNumbers: () => ({ body: { data: NUMBERS } }), sendMessage: () => queued() });
  for (const name of ['send_whatsapp_text', 'send_whatsapp_template']) {
    assert.deepEqual(await numbersOf(name), {
      disabled: false,
      options: [
        { label: '+31 6 12345678, Your Shop (default)', value: ID.other },
        { label: '+32 470 12 34 56', value: ID.message },
      ],
    });
  }
  calls.length = 0;
  // A choice of the list and an ID of an earlier step are the same value. Nothing chosen names no number.
  for (const sending_number of [ID.message, undefined, '']) await step('send_whatsapp_text', { to: '+12025550123', text: 'Yes.', sending_number });
  assert.deepEqual(calls.map(({ body }) => body.channel_account_id), [ID.message, undefined, undefined]);
});

test('says where to connect a number, and which right a key misses', async (t) => {
  const answers = [
    { body: { data: [] } },
    { body: { data: NUMBERS.slice(2) } },
    refusal(403, 'forbidden', 'This request is not permitted.', 'Ask an Owner.'),
    refusal(401, 'unauthenticated', 'This request requires authentication.', 'Make a new key.'),
  ];
  await api(t, { listSendingNumbers: (_, turn) => answers[turn - 1] });
  const says = async (words) => {
    const { disabled, placeholder, options } = await numbersOf('send_whatsapp_text');
    assert.deepEqual([disabled, options], [true, []]);
    assert.match(placeholder, words);
  };
  await says(/Connect one at https:\/\/console\.engine\.galantis\.com\.$/);
  await says(/^No WhatsApp number yet\./);
  await says(/connections:read/);
  await says(/does not know this key/);
  assert.match((await numbersOf('send_whatsapp_text', null)).placeholder, /Connect your account first/);
});

test('with a reference, another run is the same message to this person', async (t) => {
  const { calls } = await api(t, { sendMessage: () => queued() });
  const reference = 'order-1001-packed';
  await step('send_email', { ...email, reference });
  await step('send_email', { ...email, reference }, { run: 'run-2' });
  await step('send_email', { ...email, reference, to: 'grace@example.com' });
  await step('send_email', { ...email, reference: 'order-1002-packed' });
  const [one, two, person, other] = calls.map(({ key }) => key);
  assert.equal(one, two);
  assert.equal(new Set([one, person, other]).size, 3);
});

test('an agent without a flow sends the same words once, and again under another reference', async (t) => {
  // Activepieces gives such a call one fixed flow and one fixed run (DEFAULT_MCP_DATA).
  const { DEFAULT_MCP_DATA: mcp } = require('@activepieces/shared');
  const { calls } = await api(t, { sendMessage: () => queued() });
  for (const more of [{}, {}, { reference: 'second' }]) await step('send_email', { ...email, ...more }, { run: mcp.flowRunId, flow: mcp.flowId });
  assert.equal(calls[0].key, calls[1].key);
  assert.notEqual(calls[1].key, calls[2].key);
  assert.match(piece.getAction('send_email').aiMetadata.description, /go once in 24 hours.*another reference/);
});

test('a message that waits for a yes of a member says so, and where', async (t) => {
  const approval = { id: ID.other, expires_at: '2026-12-28T10:00:00Z', scheduled_at: null, review_url: 'https://console.engine.galantis.com/requests/1', message: 'A member has to approve this message.' };
  await api(t, { sendMessage: () => queued({ status: 'waiting_for_approval', approval }) });
  const { status, fix } = await step('send_email', email);
  assert.deepEqual([status, fix], ['waiting_for_approval', 'A member has to approve this message. https://console.engine.galantis.com/requests/1']);
});

test('a refused message stops the step with the reason, or goes on when asked', async (t) => {
  await api(t, { sendMessage: () => refused });
  await assert.rejects(step('send_email', email), { message: 'Galantis Engine refused the message (recipient_suppressed). Ask the person for another address.' });
  const result = await step('send_email', { ...email, go_on: true });
  assert.deepEqual([result.status, result.reason, result.fix], ['refused', 'recipient_suppressed', 'Ask the person for another address.']);
});

for (const [status, code, message, fix] of [
  [400, 'malformed_request', 'The request could not be read.', 'Send JSON.'],
  [403, 'forbidden', 'This key can only send.', 'Use a key with full access.'],
  [404, 'not_found', 'There is no such message.', 'Check the ID.'],
  [409, 'conflict', 'This key was used for another request.', 'Use another key.'],
  [429, 'rate_limited', 'Too many requests.', 'Wait 2 seconds.'],
]) {
  test(`${status}: gives the words of the API, with what to do`, async (t) => {
    const allowed = contract.$defs.ErrorCode?.enum ?? [code];
    await api(t, { sendMessage: () => refusal(status, allowed.includes(code) ? code : allowed[0], message, fix) });
    await assert.rejects(step('send_email', email), { message: `${message} ${fix} Read more: https://www.galantis.com/engine/messaging/errors` });
  });
}

test('what the API says to a program is said in the words of the step', async (t) => {
  let answer = refusal(403, 'forbidden', 'This API key may not do this.', 'Use a key that has the scope in `subject`.', [
    { pointer: '', rule: 'insufficient_scope', message: 'This credential does not carry the scope.', subject: 'messages:send' },
  ]);
  await api(t, { sendMessage: () => answer });
  await assert.rejects(step('send_email', email), /^Error: This key may not do that: it misses the right messages:send\. Create a key with full access at https:/);
  answer = refusal(409, 'conflict', 'x', 'Use a new Idempotency-Key.', [{ pointer: '/Idempotency-Key', rule: 'idempotency_key_reused', message: 'x' }]);
  // A reply that is tested again with other words has this, and its Reference is empty.
  const again = /^Error: This step did this already in the last 24 hours, .* give a new 'Reference'\.$/;
  await assert.rejects(step('send_email', email), again);
  answer = refusal(422, 'validation_failed', 'x', 'Send a message for each with POST /v1/messages/batch.', [{ pointer: '/to', rule: 'recipient_single', message: 'x' }]);
  await assert.rejects(step('send_email', email), /^Error: 'To' takes one person, so nothing was sent\. .* 'Loop on Items'\.$/);
  answer = refusal(422, 'validation_failed', 'It is wrong.', 'Change it, then send it with a new Idempotency-Key.');
  await assert.rejects(step('send_email', email), /send it, in a new run and with another 'Reference' if you gave one\. Read more/);
});

test('names no header and no operation of the API', async (t) => {
  // The sentences of the API at 3ec2d40668db, 28 December 2026 (lang/en/errors.php and public_send.php).
  let fix;
  await api(t, { sendMessage: () => refusal(409, 'conflict', 'It is not possible now.', fix), listMessages: () => refusal(429, 'too_many_requests', 'Too many requests.', fix) });
  for (const [said, wanted] of [
    ['Wait the number of seconds in Retry-After, then send the same request again. Without that header, wait a minute.', "Wait a minute, then choose Retry, 'From failed step', in Runs."],
    ['Wait as long as the Retry-After header says, then send again. The same Idempotency-Key may be used.', 'Wait a minute, then send again.'],
    ['Wait the seconds in Retry-After, then send the same request again.', "Wait a minute, then choose Retry, 'From failed step', in Runs."],
    ['Wait until some of the planned messages have left. Then send it again; the same Idempotency-Key still works.', 'Wait until some of the planned messages have left. Then send it again.'],
    ['Wait a moment, then send the same request again with the same Idempotency-Key. With a new key it could be carried out twice.', "Wait a moment, then choose Retry, 'From failed step', in Runs."],
    ['Check whether the earlier message went out. To send again, use a new Idempotency-Key.', "Check whether the earlier message went out. To send again, give another 'Reference'."],
    ['Give the link button the address it opens in `url`. Then send again with a new Idempotency-Key.', "Give the link button the address it opens in 'url'. Then send again, in a new run and with another 'Reference' if you gave one."],
    ['Set both in the console under Senders, or with `PUT /sender-identity`, which an AI app cannot call.', 'Set both in the console under Senders.'],
    ['Write to support@galantis.com and give the X-Request-Id header of this answer.', 'Write to support@galantis.com and give the time of this run.'],
  ]) {
    fix = said;
    await assert.rejects(step('send_email', email), { message: `It is not possible now. ${wanted} Read more: https://www.galantis.com/engine/messaging/errors` });
  }
  fix = 'Wait until this minute is over, then send the same request again.';
  await assert.rejects(step('find_message', { to: 'ada@example.com' }), /then try again\. Read more/);
});

test('a fault on our side may hide a message that is on its way, and says how to go on', async (t) => {
  let answer = refusal(500, 'internal_error', 'Something went wrong.', 'Send the same request again.');
  await api(t, { sendMessage: () => answer, listMessages: () => answer });
  const words = /^Error: Galantis Engine could not finish this now \(50\d\), and it may be done already\. Wait a minute\. Then, in Runs, choose Retry, 'From failed step': that does nothing twice\./;
  await assert.rejects(step('send_email', email), words);
  answer = { status: 502, raw: '<html>Bad gateway</html>' };
  await assert.rejects(step('send_email', email), words);
});

test('waits as long as the API asks and sends under the same key, and not for ever', async (t) => {
  const busy = (seconds) => refusal(429, 'too_many_requests', 'Too many requests.', 'Wait.', [], { 'Retry-After': seconds });
  let answers = [busy('0'), busy('0'), queued()];
  const { calls } = await api(t, { sendMessage: () => answers.shift() });
  assert.equal((await step('send_email', email)).status, 'queued');
  assert.equal(new Set(calls.map(({ key }) => key)).size, 1);
  answers = [busy('0'), busy('0'), busy('0'), busy('0'), queued()];
  await assert.rejects(step('send_email', email), /Too many requests/);
  answers = [busy('31'), queued()];
  await assert.rejects(step('send_email', email), /Too many requests/);
});

test('a time that is not read for certain sends nothing', async (t) => {
  const { calls } = await api(t, { sendMessage: () => ({ status: 202, body: queued().body }) });
  const at = piece.getAction('send_email').props.send_at;
  // Of a DateTime it cannot read, Activepieces makes an empty field, and an empty field sends now.
  assert.equal(at.type, 'SHORT_TEXT');
  for (const send_at of ['tomorrow at nine', '01/03/2027 09:00', '2027-13-01T09:00:00Z', 'Mon Mar 01 2027 09:00:00']) {
    await assert.rejects(step('send_email', { ...email, send_at }), /'Send At' is not a time/);
  }
  assert.equal(calls.length, 0);
  for (const [send_at, sent] of [['2027-03-01 09:00', '2027-03-01T09:00:00Z'], ['2027-03-01T09:00:00+01:00', '2027-03-01T08:00:00Z'], ['2027-03-01', '2027-03-01T00:00:00Z']]) {
    await step('send_email', { ...email, send_at });
    assert.equal(calls.at(-1).body.scheduled_at, sent);
  }
});

test('says why there is no template to choose, and shows no mark-up in a hint', async (t) => {
  let answer = { body: sample(answerOf('listTemplates'), { data: [] }) };
  await api(t, { listTemplates: () => answer });
  const { options } = piece.getAction('send_whatsapp_template').props.template;
  const said = async () => (await options({ auth: { secret_text: 'test-key' } }, {})).placeholder;
  assert.match(await said(), /^No approved template yet/);
  answer = refusal(403, 'forbidden', 'x', 'x', [{ pointer: '', rule: 'insufficient_scope', message: 'x', subject: 'templates:read' }]);
  assert.match(await said(), /misses the right templates:read/);
  // Activepieces shows the hint of a field as it stands. Only the text of a connection is Markdown.
  const steps = [...Object.values(piece.actions()), ...Object.values(piece.triggers())];
  for (const { name, props } of steps) {
    for (const [prop, { description }] of Object.entries(props)) assert.doesNotMatch(description ?? '', /`|\*\*|\]\(/, `${name}.${prop}`);
  }
});

test('a planned message gives its channel', async (t) => {
  await api(t, { sendMessage: () => ({ status: 201, body: sample(answerOf('sendMessage', 201), { id: ID.message, status: 'scheduled' }) }) });
  assert.equal((await step('send_email', { ...email, send_at: '2027-03-01T09:00:00Z' })).channel, 'email');
});

test('a refused field has the name it has in the form', async (t) => {
  let detail = { pointer: '/template/name', rule: 'exists', message: 'This template is not approved' };
  await api(t, { sendMessage: () => refusal(422, 'validation_failed', 'A field is wrong.', 'Change it.', [detail]) });
  await assert.rejects(step('send_email', email), /^Error: 'Template': This template is not approved\. Change it\./);
  detail = { ...detail, pointer: '/fallback/channel' };
  await assert.rejects(step('send_email', email), /^Error: 'fallback\.channel': /);
});

test('answers an email in its own conversation, once', async (t) => {
  const { calls } = await api(t, { showReceivedMessage: () => ({ body: received() }), sendMessage: () => queued() });
  await step('reply_to_email', { received_id: ID.received, text: 'It is with the neighbours.' });
  await step('reply_to_email', { received_id: ID.received.toUpperCase(), text: 'Yes, we did.', by_program: false }, { run: 'run-2' });
  const [one, two] = calls.filter(({ name }) => name === 'sendMessage');
  assert.deepEqual(one.body, {
    to: 'ada@example.com', channel: 'email', category: 'transactional', subject: 'Re: Your order 1001 is packed',
    reply_to: 'order-1001@k7m2q9x4.example.com', text: 'It is with the neighbours.',
    headers: { 'In-Reply-To': '<ada-1@example.com>', 'Auto-Submitted': 'auto-replied' },
  });
  assert.deepEqual(two.body.headers, { 'In-Reply-To': '<ada-1@example.com>' });
  assert.equal(one.key, two.key);
});

test('gives no answer to a program, to WhatsApp or to nobody', async (t) => {
  let mail = received({ headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }] });
  const { calls } = await api(t, { showReceivedMessage: () => ({ body: mail }), sendMessage: () => queued() });
  const go = (more) => step('reply_to_email', { received_id: ID.received, text: 'Thanks.', ...more });
  await assert.rejects(go(), /A program wrote this email/);
  mail = received({ channel: 'whatsapp' });
  await assert.rejects(go(), /Answer it with 'Send WhatsApp Text'/);
  mail = received({ from: { address: null, name: null } });
  await assert.rejects(go(), /nobody to answer/);
  await assert.rejects(go({ received_id: '../auth/credential' }), /does not hold an ID/);
  assert.equal(calls.filter(({ name }) => name === 'sendMessage').length, 0);
  mail = received({ headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }] });
  await go({ answer_programs: true });
  assert.equal(calls.at(-1).name, 'sendMessage');
});

test('sends a WhatsApp template with the values it asks for', async (t) => {
  const { calls } = await api(t, { ...templates, sendMessage: () => queued({ channel: 'whatsapp' }) });
  const { template: list, values } = piece.getAction('send_whatsapp_template').props;
  assert.deepEqual((await list.options({ auth })).options, [{ label: 'order_packed (en)', value: ID.template }]);
  assert.equal((await list.options({})).disabled, true);
  const fields = await values.props({ auth, template: ID.template });
  assert.deepEqual(Object.entries(fields).map(([name, one]) => [name, one.required]), [['shop', true], ['order', true], ['day', false]]);
  await step('send_whatsapp_template', { to: '+12025550123', template: ID.template, values: { shop: 'Your Shop', order: 1001, day: '' } });
  assert.deepEqual(calls.at(-1).body, {
    to: '+12025550123', channel: 'whatsapp', category: 'transactional', template: { name: 'order_packed', language: 'en' },
    variables: { 'send.shop': 'Your Shop', 'send.order': '1001' },
  });
});

test('sends a WhatsApp text', async (t) => {
  const { calls } = await api(t, { sendMessage: () => queued({ channel: 'whatsapp' }) });
  await step('send_whatsapp_text', { to: ' +12025550123 ', text: 'It leaves today.', sending_number: ID.other });
  assert.deepEqual(calls[0].body, { to: '+12025550123', channel: 'whatsapp', category: 'transactional', text: 'It leaves today.', channel_account_id: ID.other });
});

test('finds a sent message by its ID or its person', async (t) => {
  let answer = timeline();
  const { calls } = await api(t, { showMessageTimeline: () => answer, listMessages: () => ({ body: sample(answerOf('listMessages'), { data: [sent()] }) }) });
  const byId = await step('find_message', { message_id: ID.message });
  assert.deepEqual([byId.found, byId.messages[0].id, byId.messages[0].status], [true, ID.message, 'delivered']);
  assert.deepEqual(await step('find_message', { to: 'ada@example.com', status: 'delivered' }), byId);
  assert.deepEqual(calls.at(-1).query, { to: 'ada@example.com', status: 'delivered', limit: '10' });
  answer = refusal(404, 'not_found', 'There is no such message.', 'Check the ID.');
  assert.deepEqual(await step('find_message', { message_id: ID.message }), { found: false, messages: [] });
  await assert.rejects(step('find_message'), /Fill in 'Message ID' or 'To'/);
});

test('finds the newest message a person sent', async (t) => {
  let data = [sample(contract.$defs.ReceivedMessage, { id: ID.received })];
  await api(t, { listReceivedMessages: () => ({ body: sample(answerOf('listReceivedMessages'), { data }) }), showReceivedMessage: () => ({ body: received() }) });
  const { found, message } = await step('find_received_message', { from: 'ada@example.com' });
  assert.deepEqual([found, message.id, message.text, message.automatic], [true, ID.received, 'Can you leave it with the neighbours?', false]);
  data = [];
  assert.deepEqual(await step('find_received_message', { channel: 'email' }), { found: false, message: null });
  await assert.rejects(step('find_received_message'), /Fill in 'Received Message ID' or 'From'/);
});

test('the free call reaches our API alone, and is made once in a run', async (t) => {
  const { calls } = await api(t, {
    listContacts: () => ({ body: sample(answerOf('listContacts')) }),
    blockRecipient: () => ({ status: 201, body: sample(answerOf('blockRecipient', 201)) }),
    sendMessage: () => refusal(422, 'validation_failed', 'A field is wrong.', 'Change it.'),
  });
  const read = await step('custom_api_call', { method: 'GET', path: '/contacts', query: { per_page: 5 } });
  assert.deepEqual(read.body.data, []);
  const block = { method: 'POST', path: 'https://api.engine.galantis.com/api/v1/suppressions', body: sample(contract.$defs.BlockRecipientRequest) };
  for (const run of ['run-1', 'run-1', 'run-2']) await step('custom_api_call', block, { run });
  const keys = calls.slice(1).map(({ key }) => key);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
  await assert.rejects(step('custom_api_call', { method: 'POST', path: '/messages', body: { ...email, channel: 'email' } }), /^Error: A field is wrong\. Change it\./);
  for (const path of ['https://example.com/contacts', '//example.com', 'contacts', '@example.com']) {
    await assert.rejects(step('custom_api_call', { method: 'GET', path }), /'Path' starts with one slash/);
  }
});

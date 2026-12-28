'use strict';

// A stand-in for the API that checks each request, and each answer it gives, against
// `contract.json`, and the piece as Activepieces runs it, with its calls led to the stand-in.
const { createHmac } = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { buffer } = require('node:stream/consumers');
const Ajv = require('ajv/dist/2020').default;
const { ApFile } = require('@activepieces/pieces-framework');
const { galantisEngine: piece } = require('..');
const contract = require('./contract.json');
const { version } = require('../package.json');

const ORIGIN = 'https://api.engine.galantis.com';


const ajv = new Ajv({ strict: false, validateFormats: false });
const compiled = new Map();

const ID = Object.fromEntries(
  ['message', 'received', 'endpoint', 'other', 'event', 'delivery', 'contact', 'template'].map(
    (name, at) => [name, `0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a${(at + 90).toString(16)}`],
  ),
);

/** Throws, with every reason, where a value does not fit a schema of the contract. */
const fits = (what, schema, value) => {
  const id = JSON.stringify(schema);
  if (!compiled.has(id)) compiled.set(id, ajv.compile({ ...schema, $defs: contract.$defs }));
  const check = compiled.get(id);
  if (!check(value)) throw new Error(`${what}: ${ajv.errorsText(check.errors)}`);
};

/** `answers` says per operation what the API answers, and `calls` keeps what it was asked. */
const api = async (t, answers) => {
  const calls = [];
  const faults = [];
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://api');
      const path = url.pathname.replace('/api/v1', '');
      const found = Object.entries(contract.operations)
        .filter(([, one]) => one.method === request.method)
        .map(([name, one]) => ({
          name,
          one,
          match: path.match(new RegExp(`^${one.path.replace(/\{\w+\}/g, '([^/]+)')}$`)),
        }))
        .filter(({ match }) => match)
        .sort((a, b) => a.match.length - b.match.length)[0];
      if (!found) throw new Error(`No operation ${request.method} ${path}`);
      const { name, one, match } = found;
      if (request.headers.authorization !== 'Bearer test-key') throw new Error('No key');
      if (request.headers['galantis-client'] !== `activepieces/${version}`) throw new Error('No Galantis-Client');
      for (const [header, required] of Object.entries(one.headers)) {
        if (required && !request.headers[header.toLowerCase()]) throw new Error(`${name} without ${header}`);
      }
      const key = request.headers['idempotency-key'];
      if (key !== undefined && !/^[\x21-\x7e]{8,128}$/.test(key)) throw new Error(`Key: ${key}`);
      const query = Object.fromEntries(url.searchParams);
      for (const [parameter, value] of Object.entries(query)) {
        if (!one.query[parameter]) throw new Error(`${name} has no ${parameter}`);
        const number = one.query[parameter].type === 'integer';
        fits(`${name}?${parameter}`, one.query[parameter], number ? Number(value) : value);
      }
      const text = (await buffer(request)).toString();
      const body = text === '' ? undefined : JSON.parse(text);
      if (one.body) fits(name, one.body, body);
      calls.push({ name, id: match[1] && decodeURIComponent(match[1]), query, body, key });
      if (!answers[name]) throw new Error(`The test gives no answer to ${name}`);
      const answer = answers[name](calls.at(-1), calls.filter((each) => each.name === name).length);
      const status = answer.status || 200;
      // A server before the API answers in its own form.
      if (answer.raw !== undefined) return void response.writeHead(status, { 'Content-Type': 'text/html' }).end(answer.raw);
      if (status >= 400) fits(`${name} ${status}`, contract.$defs[contract.error], answer.body);
      else if (!(status in one.responses)) throw new Error(`${name} never answers ${status}`);
      else if (one.responses[status]) fits(`${name} ${status}`, one.responses[status], answer.body);
      response.writeHead(status, { 'Content-Type': 'application/json', ...answer.headers });
      response.end(answer.body === undefined ? undefined : JSON.stringify(answer.body));
    } catch (error) {
      faults.push(error.message);
      if (process.env.SHOW) console.error(error.message);
      response.writeHead(500, { 'Content-Type': 'application/json' }).end('{}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    if (faults.length > 0) throw new Error(faults.join('\n'));
  });
  lead(`http://127.0.0.1:${server.address().port}`);
  return { calls };
};

/**
 * The piece is one file with all it needs in it, so nothing inside it can be replaced. Its calls are
 * led where they leave Node: each has to be for our API, and goes to another address instead.
 */
const leave = https.request;
const lead = (to) => {
  const { protocol, host, hostname, port } = new URL(to);
  https.request = (options, ...rest) => {
    if (`https://${options.hostname ?? options.host}` !== ORIGIN) throw new Error(`Out: ${options.hostname ?? options.host}`);
    const led = { ...options, hostname, host: hostname, port, protocol, headers: { ...options.headers, host } };
    if (protocol === 'https:') return leave.call(https, led, ...rest);
    return http.request({ ...led, agent: undefined, agents: undefined }, ...rest);
  };
};

/** The store of one flow, which writes and reads JSON as theirs does. */
const storeOf = () => {
  const kept = new Map();
  return {
    kept,
    put: async (key, value) => (kept.set(key, JSON.stringify(value)), value),
    get: async (key) => (kept.has(key) ? JSON.parse(kept.get(key)) : null),
    delete: async (key) => void kept.delete(key),
  };
};

const authOf = (key) => ({ type: 'SECRET_TEXT', secret_text: key });
/** Runs a step in the context that the engine of Activepieces gives it. */
const step = (name, propsValue = {}, { run = 'run-1', flow = 'flow-1', at = 'step_1', key = 'test-key' } = {}) =>
  piece.getAction(name).run({
    auth: authOf(key),
    propsValue,
    run: { id: run },
    step: { name: at },
    project: { id: 'project-1' },
    flows: { current: { id: flow, version: { id: 'version-1' } } },
  });
const HOOK = 'https://cloud.activepieces.com/api/v1/webhooks/flow-1';
const trigger = (name, what, { store = storeOf(), payload = {}, propsValue = {}, key = 'test-key', webhookUrl = HOOK } = {}) =>
  piece.getTrigger(name)[what]({ auth: authOf(key), store, payload, propsValue, webhookUrl });

const refusal = (status, code, message, fix, details = [], headers = {}) => ({
  status,
  headers,
  body: {
    error: {
      code,
      message,
      retryable: status === 429 || status === 503,
      documentation_key: `errors.${code}`,
      fix,
      docs_url: 'https://www.galantis.com/engine/messaging/errors',
      plan_url: null,
      details,
    },
  },
});

/** The payload of a delivery, signed as the API signs it and written as Activepieces hands it on. */
const delivery = (name, data, { secret = 'whsec_1', time, version = 1, id = ID.event, rawBody } = {}) => {
  const body = { id: ID.delivery, event: name, version, occurred_at: '2026-12-25T10:00:04Z', data };
  if (contract.events[`${name}.v${version}`]) fits(name, contract.events[`${name}.v${version}`], body);
  const raw = JSON.stringify(body);
  const at = time || Math.floor(Date.now() / 1000);
  const hash = createHmac('sha256', secret).update(`${at}.${ID.delivery}.${raw}`).digest('hex');
  return {
    method: 'POST',
    body,
    rawBody: rawBody ?? raw,
    queryParams: {},
    headers: {
      'content-type': 'application/json',
      'galantis-signature': `t=${at},v1=${hash}`,
      'galantis-delivery-id': ID.delivery,
      'galantis-event-id': id,
    },
  };
};

const queued = (more = {}) => ({
  status: 202,
  body: {
    id: ID.message,
    status: 'queued',
    channel: 'email',
    channel_account_id: null,
    channel_choice: { picked: 'email', reason: 'named', skipped: [] },
    content_item_version: null,
    decision: { admitted: true, gate: null, reason: null, fix: null, docs_url: null, plan_url: null, country: null },
    idempotency: { applied: true, honoured_until: '2026-12-26T10:00:00Z', fix: null },
    magic_recipient: null,
    ...more,
  },
});

/** The smallest value a schema of the contract takes, with what the test says of it. */
const sample = (schema, more = {}) => {
  const make = (one) => {
    if (one.$ref) return make(contract.$defs[one.$ref.split('/').pop()]);
    if (one.enum) return one.enum[0];
    const either = one.oneOf || one.anyOf;
    if (either) return either.some((each) => each.type === 'null') ? null : make(either[0]);
    if (Array.isArray(one.type)) return null;
    if (one.type === 'object') {
      return Object.fromEntries((one.required || []).map((key) => [key, make(one.properties[key])]));
    }
    if (one.type === 'array') return one.minItems ? [make(one.items)] : [];
    return { boolean: false, integer: one.minimum || 0, number: 0 }[one.type] ?? 'x';
  };
  return { ...make(schema), ...more };
};
const answerOf = (operation, status = 200) => contract.operations[operation].responses[status];

const sent = (more = {}) =>
  sample(contract.$defs.SentMessage, {
    id: ID.message,
    channel: 'email',
    to: 'ada@example.com',
    status: 'delivered',
    category: 'transactional',
    subject: 'Your order 1001 is packed',
    created_at: '2026-12-25T10:00:00Z',
    ...more,
  });
const timeline = (more) => ({
  body: sample(answerOf('showMessageTimeline'), { message: sent(more), timeline: [] }),
});

/** An email that came in. */
const received = (more = {}) => ({
  id: ID.received,
  channel: 'email',
  from: { address: 'ada@example.com', name: 'Ada' },
  to: { address: 'order-1001@k7m2q9x4.example.com', channel_account_id: null },
  type: 'email',
  preview: 'Can you leave it with the neighbours?',
  opt_out: false,
  state: 'accepted',
  reply_window: null,
  in_reply_to: ID.message,
  received_at: '2026-12-25T10:00:00Z',
  content: {
    subject: 'Re: Your order 1001 is packed',
    text: 'Can you leave it with the neighbours?\n\nOn 24 December, Your Shop wrote:',
    reply_text: 'Can you leave it with the neighbours?',
    reply_text_found: true,
  },
  provider_message_id: null,
  event_id: ID.event,
  answers: null,
  webhook_deliveries: [],
  authentication: { dkim: 'pass', spf: 'pass', dmarc: 'pass', spam: 'pass', virus: 'pass' },
  headers: [{ name: 'Message-ID', value: '<ada-1@example.com>' }],
  attachments: [],
  ...more,
});

module.exports = {
  ApFile, HOOK, ID, ORIGIN, answerOf, api, contract, delivery, lead, piece, queued, received, refusal, sample, sent, step, storeOf, timeline, trigger,
};

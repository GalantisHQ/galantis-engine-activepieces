import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { Agent } from 'node:https';

export const API = 'https://api.engine.galantis.com/api/v1';
/** What this piece calls itself on each call. The version is that of package.json: a test holds them the same. */
export const CLIENT = 'activepieces/1.0.0';

/** The name of a field in the piece, by the name it has in the API. */
const FIELDS: Record<string, string> = {
  to: 'To',
  subject: 'Subject',
  category: 'Category',
  text: 'Text',
  html: 'HTML',
  from: 'From',
  reply_to: 'Reply To',
  attachments: 'Attachments',
  tags: 'Labels',
  scheduled_at: 'Send At',
  template: 'Template',
  variables: 'Template Values',
  channel_account_id: 'Sending Number',
  channel: 'Channel',
  status: 'Status',
  'Idempotency-Key': 'Reference',
};

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/**
 * The client of Activepieces switches the check of certificates off for the whole process, and writes
 * the request of a failed call to the log. So this piece has its own: the key goes only to a server
 * that proves its name, also behind a proxy, and the words of a message stay out of the log.
 */
const checked = axios.create({ timeout: 60_000, validateStatus: () => true });
checked.interceptors.request.use((config) => {
  config.httpsAgent ??= new Agent();
  config.httpsAgent.options.rejectUnauthorized = true;
  return config;
});

const KEYS = 'https://console.engine.galantis.com/api-keys';
/** A call that asks for nothing new. */
const NO_ANSWER = 'Galantis Engine did not answer. Check the connection of this Activepieces, then try again.';
/** A retry from the failed step keeps the run, and so the key. Each other way is a new run, and a second message. */
const RETRY = "choose Retry, 'From failed step'";
const NOT_TWICE =
  "that does nothing twice. 'On latest version', Test Step and a new run do it again, unless 'Reference' is filled in.";
const MAYBE_DONE = `Galantis Engine did not answer, so this may be done already. In Runs, ${RETRY}: ${NOT_TWICE}`;
/** A fault on our side, or of a server before it, says nothing about the work. */
const faultOf = (status: number) =>
  `Galantis Engine could not finish this now (${status}), and it may be done already. Wait a minute. Then, in Runs, ${RETRY}: ${NOT_TWICE}`;

/** Where the API says how long to wait, the step waits and asks again under the same key. In seconds. */
const LONGEST_WAIT = 30;
const WAITS = 3;

/** What the API refused, in the words of the API. */
export class Refusal extends Error {
  constructor(message: string, readonly status: number, readonly detail?: ErrorDetail, readonly plan?: string | null) {
    super(message);
  }
}

/** Makes one call and gives its body. A status in `allow` is an answer too, and gives nothing. */
export async function call<T = unknown>(key: string, request: Call & { allow: number[] }): Promise<T | undefined>;
export async function call<T = unknown>(key: string, request: Call): Promise<T>;
export async function call<T>(key: string, request: Call & { allow?: number[] }): Promise<T | undefined> {
  const { status, data: body } = await answerTo<T>({
    method: request.method ?? 'GET',
    url: `${API}${request.path}`,
    headers: {
      Accept: 'application/json',
      'Accept-Language': 'en',
      'Galantis-Client': CLIENT,
      Authorization: `Bearer ${key.trim()}`,
      ...(request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : {}),
    },
    ...(request.query ? { params: request.query } : {}),
    ...(request.body ? { data: request.body } : {}),
  }, request.once ? MAYBE_DONE : NO_ANSWER);
  if (request.allow?.includes(status)) return undefined;
  if (status >= 500 && request.once) throw new Refusal(faultOf(status), status);
  if (status >= 300) throw refusal(status, body, request.once);
  return body;
}

async function answerTo<T>(config: AxiosRequestConfig, noAnswer: string): Promise<AxiosResponse<T>> {
  for (let turn = 0; ; turn++) {
    const response = await checked.request<T>(config).catch((_) => {
      throw new Error(noAnswer);
    });
    const wait = Number(response.headers['retry-after'] ?? Number.NaN);
    const asksToWait = response.status === 429 || response.status === 503;
    if (!asksToWait || !(wait >= 0 && wait <= LONGEST_WAIT) || turn >= WAITS) return response;
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  }
}

function refusal(status: number, body: unknown, once = false): Refusal {
  const error = (body as { error?: ApiError } | undefined)?.error ?? {};
  const detail = error.details?.[0];
  const own = ownWords(status, detail);
  if (own) return new Refusal(own, status, detail);
  const field = fieldOf(detail?.pointer);
  const said = sentence(detail?.message ?? error.message ?? `Galantis Engine answered ${status}`);
  const message = [
    field ? `'${field}': ${said}` : said,
    plain(error.fix, once) ?? 'Try again later.',
    error.plan_url && `Your plan: ${error.plan_url}`,
    error.docs_url && `Read more: ${error.docs_url}`,
  ];
  return new Refusal(message.filter(Boolean).join(' '), status, detail, error.plan_url);
}

/** Refusals whose words in the API are for who writes a program, and not for who fills in a step. */
function ownWords(status: number, detail?: ErrorDetail): string | undefined {
  if (status === 401) {
    return `Galantis Engine does not know this key, or it was deleted. Copy a key that works from ${KEYS} and put it in the connection.`;
  }
  if (detail?.rule === 'insufficient_scope') {
    return `This key may not do that${detail.subject ? `: it misses the right ${detail.subject}` : ''}. Create a key with full access at ${KEYS} and put it in the connection.`;
  }
  if (detail?.rule === 'idempotency_key_reused') {
    // A reply has this too without a reference: its key is the email it answers.
    return "This step did this already in the last 24 hours, with something else in its fields, so nothing was done now. To do it again, give a new 'Reference'.";
  }
  if (detail?.rule === 'recipient_single') {
    return "'To' takes one person, so nothing was sent. To reach more people, repeat this step for each of them with 'Loop on Items'.";
  }
  if (detail?.rule === 'idempotency_committed') {
    return `An earlier try of this step did it already, so nothing was done again.${detail.subject ? ` Its ID is ${detail.subject}.` : ''}`;
  }
  return undefined;
}

/**
 * The API tells a program about its headers. A step has none, and the key of a send is made by this
 * piece: so each of those sentences becomes what a person does here, or goes.
 */
const SENTENCES: [RegExp, string][] = [
  [/ If you sent none, first check whether the request was carried out\./g, ''],
  [/ With a new key it could be carried out twice\./g, ''],
  [/ The same Idempotency-Key may be used\./g, ''],
  [/; the same Idempotency-Key still works/g, ''],
  [/,? with the same Idempotency-Key/g, ''],
  [/\buse a new Idempotency-Key( for a changed request)?/gi, "give another 'Reference'"],
  [/,? (?:with|and) a new Idempotency-Key\b/g, ", in a new run and with another 'Reference' if you gave one"],
  [/Wait (?:the (?:number of )?seconds in Retry-After|as long as the Retry-After header says|for the time in Retry-After)/g, 'Wait a minute'],
  [/, or a minute where that header is missing| Without that header, wait a minute\./g, ''],
  [/, or with `PUT \/sender-identity`, which an AI app cannot call/g, ''],
  [/the X-Request-Id header of this answer/g, 'the time of this run'],
  [/`/g, "'"],
];

export const plain = (words?: string | null, once = true) =>
  words &&
  SENTENCES.reduce((said, [from, to]) => said.replace(from, to), words).replace(
    /send the same request again/g,
    once ? `${RETRY}, in Runs` : 'try again',
  );

/** `/template/name` is the field Template. A field the piece has not keeps its path. */
function fieldOf(pointer?: string): string | undefined {
  const path = pointer?.replace(/^\//, '').split('/') ?? [];
  for (let length = path.length; length > 0; length--) {
    const known = FIELDS[path.slice(0, length).join('.')];
    if (known) return known;
  }
  return path.join('.') || undefined;
}

const sentence = (words: string) => (/[.?!]$/.test(words) ? words : `${words}.`);

/** The values that were filled in. */
export function given<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  ) as Partial<T>;
}

/** An ID goes into the address of the call, so it is an ID and nothing else. */
export function idOf(value: unknown, label: string): string {
  const id = String(value ?? '').trim();
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return id.toLowerCase();
  throw new Error(`'${label}' does not hold an ID. Take it from an earlier step.`);
}

type Call = {
  method?: Method;
  path: string;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  idempotencyKey?: string;
  /** The call does something, and a second one under another key does it again. */
  once?: boolean;
};
type ErrorDetail = { pointer?: string; rule?: string; message?: string; subject?: string; limit?: number; current?: number };
type ApiError = { message?: string; fix?: string; docs_url?: string; plan_url?: string | null; details?: ErrorDetail[] };

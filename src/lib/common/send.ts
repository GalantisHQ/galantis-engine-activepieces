import { ApFile } from '@activepieces/pieces-framework';
import { createHash } from 'node:crypto';
import { call, given, plain } from './client';

/** Sends one message under its key. A refusal comes back as an answer, and stops the step unless it may go on. */
export async function send({ context, body, about }: { context: Step; body: Body; about?: string }) {
  const { propsValue } = context;
  const result = await call<Result>(context.auth.secret_text, {
    method: 'POST',
    path: '/messages',
    body,
    idempotencyKey: keyOf({ context, body, about }),
    once: true,
  });
  const { reason = null, plan_url: plan } = result.decision ?? {};
  const fix = plain(result.decision?.fix) ?? null;
  if (result.status === 'refused' && propsValue['go_on'] !== true) {
    throw new Error(
      `Galantis Engine refused the message (${reason ?? 'no reason was given'}). ${fix ?? 'Nothing was sent.'}${plan ? ` Your plan: ${plan}` : ''}`,
    );
  }
  // Where a member has to say yes first, the way on is what it waits for and the page to say it on.
  const waits = result.approval ? `${result.approval.message} ${result.approval.review_url}` : null;
  return { id: result.id, status: result.status, channel: result.channel ?? body['channel'], to: body.to, reason, fix: fix ?? waits };
}

/**
 * The key of one message. A retry of a run keeps its run, its step and its words, so the API knows
 * the message and sends nothing new. With a reference of the person, or an email that is answered
 * (`about`), the run and the words are left out: a second run is the same message too.
 */
export function keyOf({ context, body, about }: { context: Step; body: Body; about?: string }): string {
  const reference = context.propsValue['reference'];
  const what = reference
    ? ['reference', body.to, String(reference)]
    : about
      ? ['about', about]
      : ['run', context.run.id, sorted(body)];
  const parts = [context.project.id, context.flows.current.id, context.step.name, ...what];
  return `activepieces-${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`;
}

/** The same input in another order is the same input. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, one]) => [key, sorted(one)]);
}

/** What the two email steps share: the words, the sender, the labels and the files. */
export function emailOf(input: EmailInput): Record<string, unknown> {
  if (!input.text && !input.html) throw new Error("Fill in 'Text', 'HTML' or both.");
  const tags = Object.entries(input.labels ?? {}).map(([name, value]) => ({ name, value: String(value) }));
  const files = ((input.attachments ?? []) as { file?: ApFile | null; name?: string }[]).map(({ file, name }) => {
    // The email does not leave without a file that was asked for.
    if (!file?.data?.length) throw new Error("'Attachments' names a file that is empty or was not found.");
    return { filename: name?.trim() || file.filename, content: file.base64 };
  });
  return {
    ...given({ text: input.text, html: input.html, from: input.from, reply_to: input.reply_to }),
    ...(tags.length > 0 ? { tags } : {}),
    ...(files.length > 0 ? { attachments: files } : {}),
  };
}

/** Day first or month first is not guessed: a time that is read wrong is a message at a wrong time. */
const TIME = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) ?(Z|[+-]\d{2}:\d{2})?)?$/i;

export function timeOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const [, day, hour = '00:00', zone = 'Z'] = TIME.exec(String(value).trim()) ?? [];
  const time = new Date(`${day}T${hour}${zone}`);
  if (Number.isNaN(time.getTime())) {
    throw new Error("'Send At' is not a time that can be read, so nothing was sent. Write it as 2027-03-01T09:00:00+01:00.");
  }
  return time.toISOString().replace(/\.\d+Z$/, 'Z');
}

type Body = Record<string, unknown> & { to: string };
type Step = {
  auth: { secret_text: string };
  propsValue: Record<string, unknown>;
  run: { id: string };
  step: { name: string };
  project: { id: string };
  flows: { current: { id: string } };
};
type EmailInput = {
  text?: string;
  html?: string;
  from?: string;
  reply_to?: string;
  labels?: Record<string, unknown>;
  attachments?: unknown[];
};
type Result = {
  id: string;
  status: string;
  /** A planned message has no channel yet in the answer. */
  channel?: string;
  decision?: { reason: string | null; fix: string | null; plan_url: string | null };
  approval?: { message: string; review_url: string };
};

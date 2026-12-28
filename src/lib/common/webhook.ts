import { Store } from '@activepieces/pieces-framework';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { call, Refusal } from './client';

const KEPT = 'galantis_endpoint';
const SEEN = 'galantis_seen';

/** Activepieces takes a call at once and runs it from a queue, so a signature may be a day old. */
const TOLERANCE = 24 * 60 * 60;

/** Makes the endpoint. The API shows its secret once, and the flow keeps it. */
export async function subscribe({ auth, webhookUrl, store }: Hook, events: string[]): Promise<void> {
  const make = () =>
    call<{ secret: string; endpoint: { id: string } }>(auth.secret_text, {
      method: 'POST',
      path: '/webhook-endpoints',
      body: { url: webhookUrl, description: 'Activepieces', event_names: events },
      // Never the same twice: the answer to a key used before holds no secret.
      idempotencyKey: `activepieces-endpoint-${randomUUID()}`,
    });
  const made = await make().catch(async (error) => {
    const detail = error instanceof Refusal ? error.detail : undefined;
    if (error instanceof Refusal && detail?.rule === 'limit_reached') {
      // The screen shows some 200 signs of this, so what to do comes first.
      throw new Refusal(
        `Turn off another flow that starts on Galantis Engine, or take a larger plan${error.plan ? ` at ${error.plan}` : ''}. Each such flow uses a webhook endpoint, and this project has ${detail.current} of the ${detail.limit} in its plan.`,
        error.status,
        detail,
      );
    }
    if (detail?.rule !== 'webhook_url_already_registered' || !detail.subject) throw error;
    // The address is of this flow alone, so an endpoint that holds it is one we lost the secret of.
    await remove(auth.secret_text, detail.subject);
    return await make();
  });
  await store.put<Kept>(KEPT, { id: made.endpoint.id, secret: made.secret });
}

/** Takes the endpoint away. One that is gone already is what was asked for. */
export async function unsubscribe({ auth, store }: Hook): Promise<void> {
  const kept = await store.get<Kept>(KEPT);
  if (kept) await remove(auth.secret_text, kept.id);
  await store.delete(KEPT);
}

const remove = (key: string, id: string) =>
  call(key, {
    method: 'DELETE',
    path: `/webhook-endpoints/${id}`,
    idempotencyKey: `activepieces-endpoint-${randomUUID()}`,
    allow: [404],
  });

/**
 * The event of a call, or nothing where it is not ours, came before, or was not asked for. The
 * signature is checked over the raw body. Where Activepieces hands no raw body, the body is not
 * believed: the event is read from the API by its ID.
 */
export async function eventOf({ auth, store, payload }: Hook, events: string[]): Promise<Event | undefined> {
  const raw = Buffer.isBuffer(payload.rawBody) ? payload.rawBody.toString('utf8') : payload.rawBody;
  let id = headerOf(payload, 'galantis-event-id');
  let event: Omit<Event, 'id'> | undefined;
  if (typeof raw === 'string') {
    const secret = (await store.get<Kept>(KEPT))?.secret;
    if (!isSigned(payload, raw, secret)) return undefined;
    const { event: name, occurred_at, data } = JSON.parse(raw);
    event = { name, occurred_at, data };
    // The signature covers the body and not the headers, so the ID in the body wins.
    if (typeof data?.event_id === 'string') id = data.event_id;
  }
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  if (((await store.get<string[]>(SEEN)) ?? []).includes(id)) return undefined;
  event ??= await call<Event>(auth.secret_text, { path: `/events/${id}`, allow: [404] });
  return event && events.includes(event.name) ? { ...event, id } : undefined;
}

/** Keeps the ID, after the event was read whole, so a second delivery starts nothing. */
export async function remember(store: Store, id: string): Promise<void> {
  const seen = (await store.get<string[]>(SEEN)) ?? [];
  await store.put(SEEN, [...seen, id].slice(-200));
}

/** The last events, for the test in the builder. */
export async function lastEvents(key: string, name: string): Promise<Event[]> {
  const query = { name, limit: '5' };
  return (await call<{ data: Event[] }>(key, { path: '/events', query })).data;
}

function headerOf(payload: Payload, name: string): string | undefined {
  return Object.entries(payload.headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
}

/** `t=<seconds>,v1=<hex>`: the HMAC-SHA256 of `<t>.<delivery id>.<raw body>` with the secret of the endpoint. */
function isSigned(payload: Payload, raw: string, secret: string | undefined): boolean {
  const delivery = headerOf(payload, 'galantis-delivery-id');
  const parts = (headerOf(payload, 'galantis-signature') ?? '').split(',').map((part) => part.trim());
  const time = parts.find((part) => /^t=\d{1,12}$/.test(part))?.slice(2);
  if (!secret || !delivery || !time) return false;
  if (Math.abs(Date.now() / 1000 - Number(time)) > TOLERANCE) return false;
  const expected = createHmac('sha256', secret).update(`${time}.${delivery}.${raw}`).digest();
  // While a new secret takes the place of an old one there are two, and one that fits is enough.
  return parts
    .filter((part) => /^v1=[0-9a-f]{64}$/.test(part))
    .some((part) => timingSafeEqual(Buffer.from(part.slice(3), 'hex'), expected));
}

type Payload = { headers: Record<string, string>; rawBody?: unknown };
type Kept = { id: string; secret: string };
type Hook = { auth: { secret_text: string }; store: Store; webhookUrl: string; payload: Payload };
export type Event = {
  id: string;
  name: string;
  occurred_at: string;
  contact_id?: string | null;
  data: Record<string, unknown>;
};

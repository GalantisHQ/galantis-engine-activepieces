import { createTrigger, TriggerStrategy } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call } from '../common/client';
import { Sent, sentShape } from '../common/messages';
import { Event, eventOf, lastEvents, remember, subscribe, unsubscribe } from '../common/webhook';

const ID = '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b';
const AT = '2026-12-25T10:00:04Z';
/** An example holds each field of a real event, so a flow can be built before the first one. */
const exampleOf = ({ status, reason = null, reason_message = null }: Outcome, data: Record<string, string>) => ({
  event_id: '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5f',
  occurred_at: AT,
  message_id: ID,
  channel: 'email',
  message: {
    id: ID,
    status,
    channel: 'email',
    to: 'ada@example.com',
    subject: 'Your order 1001 is packed',
    template: null,
    category: 'transactional',
    reason,
    reason_message,
    labels: { order: '1001' },
    created_at: '2026-12-25T10:00:00Z',
    scheduled_at: null,
  },
  data: { message_id: ID, channel: 'email', tags: [{ name: 'order', value: '1001' }], ...data },
});

/** The event names the message by its ID, so the message is read for the address and the subject. */
async function read(key: string, event: Event) {
  const id = event.data['message_id'];
  const found = id
    ? await call<{ message: Sent }>(key, { path: `/messages/${id}/timeline`, allow: [403, 404] })
    : undefined;
  return {
    event_id: event.id,
    occurred_at: event.occurred_at,
    message_id: id ?? null,
    channel: found?.message.channel ?? event.data['channel'] ?? null,
    message: found ? sentShape(found.message) : null,
    data: event.data,
  };
}

const messageTrigger = ({ event, name, displayName, description, ai, none, sampleData }: Words) =>
  createTrigger({
    auth: galantisEngineAuth,
    name,
    displayName,
    description,
    aiMetadata: { description: ai },
    type: TriggerStrategy.WEBHOOK,
    props: {},
    sampleData,
    onEnable: (context) => subscribe(context, [event]),
    onDisable: (context) => unsubscribe(context),
    async run(context) {
      const found = await eventOf(context, [event]);
      if (!found) return [];
      const item = await read(context.auth.secret_text, found);
      await remember(context.store, found.id);
      return [item];
    },
    async test({ auth }) {
      const events = await lastEvents(auth.secret_text, event);
      // An empty list leaves the screen as it was, without a word. An example gives the fields to build with.
      if (events.length === 0) return [{ ...sampleData, message: { ...sampleData.message, subject: none } }];
      return await Promise.all(events.map((one) => read(auth.secret_text, one)));
    },
  });

export const messageDelivered = messageTrigger({
  event: 'message.delivered',
  name: 'message_delivered',
  displayName: 'Message Delivered',
  description: 'Triggers when an email or a WhatsApp message was delivered.',
  ai: 'Starts when a message you sent was delivered, with the message and its labels.',
  none: 'An example, because no message was delivered yet',
  sampleData: exampleOf({ status: 'delivered' }, { delivered_at: AT }),
});

export const emailBounced = messageTrigger({
  event: 'message.bounced',
  name: 'email_bounced',
  displayName: 'Email Bounced',
  description: 'Triggers when an email came back.',
  ai: 'Starts when an email you sent came back, with the message, its labels and the kind of bounce.',
  none: 'An example, because no email came back yet',
  sampleData: exampleOf(
    { status: 'failed', reason: 'address_refused', reason_message: 'The mail server of the recipient refuses the address.' },
    { bounce: 'permanent', bounced_at: AT },
  ),
});

type Outcome = { status: string; reason?: string | null; reason_message?: string | null };
type Words = {
  event: string;
  name: string;
  displayName: string;
  description: string;
  ai: string;
  none: string;
  sampleData: ReturnType<typeof exampleOf>;
};

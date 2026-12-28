import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call } from '../common/client';
import { Received, receivedShape } from '../common/messages';
import * as props from '../common/props';
import { Event, eventOf, lastEvents, remember, subscribe, unsubscribe } from '../common/webhook';

const EVENTS = ['message.received'];

const sampleData = {
  event_id: '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5f',
  received_id: '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5c',
  channel: 'email',
  from: 'ada@example.com',
  from_name: 'Ada',
  to: 'order-1001@k7m2q9x4.example.com',
  subject: 'Re: Your order 1001 is packed',
  text: 'Can you leave it with the neighbours?',
  answers_message: '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b',
  automatic: false,
  received_at: '2026-12-25T10:00:00Z',
};

export const messageReceived = createTrigger({
  auth: galantisEngineAuth,
  name: 'message_received',
  displayName: 'New Answer or Message',
  description: 'Triggers when somebody writes to you, by email or on WhatsApp.',
  aiMetadata: { description: 'Starts when a person answers or writes to you, with who wrote and what.' },
  type: TriggerStrategy.WEBHOOK,
  props: {
    channel: props.channel,
    only_answers: Property.Checkbox({
      displayName: 'Only Answers',
      description: 'Leaves out an email that answers none of yours. A WhatsApp message always starts the flow.',
      required: false,
      defaultValue: false,
    }),
    automatic_too: Property.Checkbox({
      displayName: 'Start on Automatic Emails',
      description: 'An out of office reply is an email too. Leave this off, and it starts nothing.',
      required: false,
      defaultValue: false,
    }),
  },
  sampleData,
  onEnable: (context) => subscribe(context, EVENTS),
  onDisable: (context) => unsubscribe(context),
  async run(context) {
    const event = await eventOf(context, EVENTS);
    if (!event) return [];
    const item = await read(context.auth.secret_text, event, context.propsValue);
    await remember(context.store, event.id);
    return item ? [item] : [];
  },
  async test({ auth, propsValue }) {
    const events = await lastEvents(auth.secret_text, EVENTS[0]);
    const found = (await Promise.all(events.map((event) => read(auth.secret_text, event, propsValue)))).filter(Boolean);
    // An empty list leaves the screen as it was, without a word. An example gives the fields to build with.
    return found.length > 0 ? found : [{ ...sampleData, text: 'An example, because no message of this kind came in yet.' }];
  },
});

/** Who wrote and what, or nothing where the person asked to leave it out. */
async function read(key: string, event: Event, wants: Wants) {
  const mailId = event.data['received_mail_id'];
  if (wants.channel && wants.channel !== (mailId ? 'email' : 'whatsapp')) return undefined;
  if (!mailId) return event.data['content'] ? await readWhatsApp(key, event) : undefined;

  // The event of an email holds its ID and none of its words.
  const message = await call<Received>(key, { path: `/messages/received/${mailId}`, allow: [404] });
  if (!message) return undefined;
  const { id, ...rest } = receivedShape(message);
  const answers = event.data['answers_message_id'] ?? rest.answers_message;
  if (rest.automatic && wants.automatic_too !== true) return undefined;
  if (!answers && wants.only_answers === true) return undefined;
  return { event_id: event.id, received_id: id, ...rest, answers_message: answers };
}

/** The event of a WhatsApp message holds the words and not who wrote them. */
async function readWhatsApp(key: string, event: Event) {
  const stored =
    event.contact_id === undefined ? await call<Event>(key, { path: `/events/${event.id}`, allow: [403, 404] }) : event;
  const contact = stored?.contact_id
    ? await call<Contact>(key, { path: `/contacts/${stored.contact_id}`, allow: [403, 404] })
    : undefined;
  const phone = contact?.identities?.find((one) => one.type === 'whatsapp_phone' && one.is_active);
  const content = event.data['content'] as { body?: string; text?: string; caption?: string };
  return {
    event_id: event.id,
    received_id: null,
    channel: 'whatsapp',
    from: phone?.normalized_value ?? null,
    from_name: contact?.display_name ?? null,
    to: null,
    subject: null,
    text: content.body ?? content.text ?? content.caption ?? null,
    answers_message: null,
    automatic: false,
    received_at: event.occurred_at,
  };
}

type Wants = { channel?: string; only_answers?: boolean; automatic_too?: boolean };
type Contact = {
  display_name?: string | null;
  identities?: { type: string; is_active: boolean; normalized_value: string }[];
};

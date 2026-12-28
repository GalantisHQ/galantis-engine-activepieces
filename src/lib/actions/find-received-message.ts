import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call, given, idOf } from '../common/client';
import { Received, receivedShape } from '../common/messages';
import * as props from '../common/props';

export const findReceivedMessage = createAction({
  auth: galantisEngineAuth,
  name: 'find_received_message',
  displayName: 'Find Received Message',
  description: 'Finds the newest message that a person sent to you.',
  audience: 'both',
  aiMetadata: {
    description: 'Read what came in: one received message by its ID, or the newest one from a person or a channel.',
    idempotent: true,
  },
  props: {
    received_id: Property.ShortText({
      displayName: 'Received Message ID',
      description: 'With this field, the others are not used.',
      required: false,
    }),
    from: Property.ShortText({
      displayName: 'From',
      description: 'An email address, or a phone number with a plus sign and the country code.',
      required: false,
    }),
    channel: props.channel,
  },
  async run({ auth, propsValue: { received_id: given_id, from, channel } }) {
    let id = given_id ? idOf(given_id, 'Received Message ID') : undefined;
    if (!id) {
      if (!from && !channel) throw new Error("Fill in 'Received Message ID' or 'From'.");
      const query = { ...(given({ from, channel }) as Record<string, string>), limit: '1' };
      id = (await call<{ data: Received[] }>(auth.secret_text, { path: '/messages/received', query })).data[0]?.id;
    }
    // The list holds no words, so the message itself is read.
    const message = id
      ? await call<Received>(auth.secret_text, { path: `/messages/received/${id}`, allow: [404] })
      : undefined;
    return { found: Boolean(message), message: message ? receivedShape(message) : null };
  },
});

import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call, given, idOf } from '../common/client';
import { Sent, sentShape } from '../common/messages';
import * as props from '../common/props';

const STATUSES = ['scheduled', 'waiting_for_approval', 'queued', 'sent', 'delivered', 'read', 'failed', 'refused', 'canceled', 'uncertain'];

export const findMessage = createAction({
  auth: galantisEngineAuth,
  name: 'find_message',
  displayName: 'Find Message',
  description: 'Finds messages you sent, with their status now.',
  audience: 'both',
  aiMetadata: {
    description: 'Look up a sent message by its ID, or the newest messages to one person, with the status and the reason.',
    idempotent: true,
  },
  props: {
    message_id: Property.ShortText({
      displayName: 'Message ID',
      description: 'The id of the step that sent it. With this field, the others are not used.',
      required: false,
    }),
    to: Property.ShortText({
      displayName: 'To',
      description: 'An email address, or a phone number with a plus sign and the country code. The newest comes first.',
      required: false,
    }),
    channel: props.channel,
    status: Property.StaticDropdown({
      displayName: 'Status',
      required: false,
      options: { options: STATUSES.map((value) => ({ label: `${value[0].toUpperCase()}${value.slice(1).replaceAll('_', ' ')}`, value })) },
    }),
  },
  async run({ auth, propsValue: { message_id: id, to, channel, status } }) {
    if (id) {
      const path = `/messages/${idOf(id, 'Message ID')}/timeline`;
      const found = await call<{ message: Sent }>(auth.secret_text, { path, allow: [404] });
      return { found: Boolean(found), messages: found ? [sentShape(found.message)] : [] };
    }
    if (!to && !channel && !status) throw new Error("Fill in 'Message ID' or 'To'.");
    const query = { ...(given({ to, channel, status }) as Record<string, string>), limit: '10' };
    const { data } = await call<{ data: Sent[] }>(auth.secret_text, { path: '/messages', query });
    return { found: data.length > 0, messages: data.map(sentShape) };
  },
});

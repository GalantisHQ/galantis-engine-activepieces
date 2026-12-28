import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { given } from '../common/client';
import * as props from '../common/props';
import { emailOf, send, timeOf } from '../common/send';

export const sendEmail = createAction({
  auth: galantisEngineAuth,
  name: 'send_email',
  displayName: 'Send Email',
  description: 'Sends an email to one person.',
  audience: 'both',
  aiMetadata: {
    description:
      'Send one email to one address from a verified domain. Pick it for a first message; to answer an email that came in, use Reply to Email. A marketing email needs the consent of the person. The same words to the same person go once in 24 hours. To send them again, give another reference.',
    idempotent: true,
  },
  props: {
    to: Property.ShortText({ displayName: 'To', description: 'One email address.', required: true }),
    subject: Property.ShortText({ displayName: 'Subject', required: true }),
    text: props.text,
    html: props.html,
    category: Property.StaticDropdown({
      displayName: 'Category',
      description: 'What the email is for. A marketing email to a person who gave no permission is refused.',
      required: true,
      defaultValue: 'transactional',
      options: {
        options: [
          { label: 'Transactional: an order or an answer', value: 'transactional' },
          { label: 'Marketing: only to people who said yes', value: 'marketing' },
          { label: 'Authentication: a login code or link', value: 'authentication' },
        ],
      },
    }),
    from: props.from,
    reply_to: Property.ShortText({
      displayName: 'Reply To',
      description: 'Where an answer goes. Use an address on your receiving host to start a flow with the answer.',
      required: false,
    }),
    attachments: props.attachments,
    labels: props.labels,
    send_at: props.sendAt,
    go_on: props.goOn,
    reference: props.reference,
  },
  async run(context) {
    const input = context.propsValue;
    return await send({
      context,
      body: {
        to: input.to.trim(),
        channel: 'email',
        category: input.category,
        subject: input.subject,
        ...emailOf(input),
        ...given({ scheduled_at: timeOf(input.send_at) }),
      },
    });
  },
});

import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call, idOf } from '../common/client';
import { isAutomatic, mailHeader, Received } from '../common/messages';
import * as props from '../common/props';
import { emailOf, send } from '../common/send';

export const replyToEmail = createAction({
  auth: galantisEngineAuth,
  name: 'reply_to_email',
  displayName: 'Reply to Email',
  description: 'Answers an email that came in, in the same conversation.',
  audience: 'both',
  aiMetadata: {
    description:
      'Answer a received email by its ID, in the same thread. An email that a program wrote gets no answer unless you allow it. One step answers an email once within 24 hours.',
    idempotent: true,
  },
  props: {
    received_id: Property.ShortText({
      displayName: 'Received Message ID',
      description: 'Take received_id from the trigger New Answer or Message, or id from Find Received Message.',
      required: true,
    }),
    text: props.text,
    html: props.html,
    subject: Property.ShortText({
      displayName: 'Subject',
      description: 'Leave it empty for the subject of the email, with Re: before it.',
      required: false,
    }),
    from: props.from,
    reply_to: Property.ShortText({
      displayName: 'Reply To',
      description: 'Where the next answer goes. Leave it empty for the address this email came in at.',
      required: false,
    }),
    attachments: props.attachments,
    labels: props.labels,
    by_program: Property.Checkbox({
      displayName: 'Written by a Program',
      description: 'Marks the answer, so other programs leave it alone. Turn it off when a person wrote the words.',
      required: false,
      defaultValue: true,
    }),
    answer_programs: Property.Checkbox({
      displayName: 'Answer Programs Too',
      description: 'An out of office reply gets no answer. Two programs that answer each other may never stop.',
      required: false,
      defaultValue: false,
    }),
    go_on: props.goOn,
    reference: Property.ShortText({
      displayName: 'Reference',
      description:
        'Leave it empty, and this step answers an email once in 24 hours, also from another run. To answer it again, give a name of your own, such as second-answer. Put no personal data in it.',
      required: false,
    }),
  },
  async run(context) {
    const input = context.propsValue;
    const id = idOf(input.received_id, 'Received Message ID');
    const received = await call<Received>(context.auth.secret_text, { path: `/messages/received/${id}` });
    if (received.channel !== 'email') {
      throw new Error("This is a WhatsApp message. Answer it with 'Send WhatsApp Text'.");
    }
    if (!received.from.address) {
      throw new Error('The sender of this email is not known any more, so there is nobody to answer.');
    }
    if (isAutomatic(received) && input.answer_programs !== true) {
      throw new Error("A program wrote this email, so it gets no answer. Turn on 'Answer Programs Too' to answer it.");
    }
    const messageId = mailHeader(received, 'message-id');
    const subject = received.content?.subject || 'your email';
    const headers = {
      ...(messageId ? { 'In-Reply-To': messageId } : {}),
      ...(input.by_program === false ? {} : { 'Auto-Submitted': 'auto-replied' }),
    };
    return await send({
      context,
      about: id,
      body: {
        to: received.from.address,
        channel: 'email',
        category: 'transactional',
        subject: input.subject || (/^re:/i.test(subject) ? subject : `Re: ${subject}`).slice(0, 255),
        ...(received.to.address ? { reply_to: received.to.address } : {}),
        ...emailOf(input),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      },
    });
  },
});

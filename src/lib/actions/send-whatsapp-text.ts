import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { given } from '../common/client';
import * as props from '../common/props';
import { send, timeOf } from '../common/send';

export const sendWhatsAppText = createAction({
  auth: galantisEngineAuth,
  name: 'send_whatsapp_text',
  displayName: 'Send WhatsApp Text',
  description: 'Answers a person on WhatsApp in your own words.',
  audience: 'both',
  aiMetadata: {
    description:
      'Answer on WhatsApp in free words, within 24 hours after the person wrote to you. After that, use Send WhatsApp Template. The same words to the same person go once in 24 hours. To send them again, give another reference.',
    idempotent: true,
  },
  props: {
    to: props.phone,
    text: Property.LongText({
      displayName: 'Text',
      description: 'You can send a text for 24 hours after the person wrote to you. After that, send a template.',
      required: true,
    }),
    sending_number: props.sendingNumber,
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
        channel: 'whatsapp',
        category: 'transactional',
        text: input.text,
        ...given({ channel_account_id: input.sending_number, scheduled_at: timeOf(input.send_at) }),
      },
    });
  },
});

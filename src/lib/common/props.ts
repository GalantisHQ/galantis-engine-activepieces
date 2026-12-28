import { Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call, Refusal } from './client';

type SendingNumber = { id: string; address: string | null; display_name: string | null; state: string; default: boolean };
/** A list with nothing to choose, and why. */
export const nothing = (placeholder: string) => ({ disabled: true, placeholder, options: [] });
const nameOf = (one: SendingNumber) =>
  `${[one.address, one.display_name].filter(Boolean).join(', ') || one.id}${one.default ? ' (default)' : ''}`;

export const text = Property.LongText({
  displayName: 'Text',
  description: 'The email as plain text. Fill in this field, the HTML, or both.',
  required: false,
});
export const html = Property.LongText({ displayName: 'HTML', description: 'The email as HTML.', required: false });
export const from = Property.ShortText({
  displayName: 'From',
  description:
    'An address on a verified domain of yours, alone or behind a name, such as Your Shop <orders@news.yourshop.com>. Leave it empty for the default sender of your project.',
  required: false,
});
export const attachments = Property.Array({
  displayName: 'Attachments',
  description: 'Choose a file of an earlier step, or give a link to a file.',
  required: false,
  properties: {
    file: Property.File({ displayName: 'File', required: true }),
    // A file given as base64 has no name, and Activepieces calls it unknown.txt.
    name: Property.ShortText({
      displayName: 'File Name',
      description: 'Such as invoice-1001.pdf. Leave it empty to keep the name of the file.',
      required: false,
    }),
  },
});
export const labels = Property.Object({
  displayName: 'Labels',
  description:
    'Labels of your own, such as order with the value 1001. Use letters, digits, dashes and underscores, and no personal data.',
  required: false,
});
// Not a DateTime: Activepieces makes an empty field of a time it cannot read, and an empty field sends now.
export const sendAt = Property.ShortText({
  displayName: 'Send At',
  description: 'Leave it empty to send now, or write 2027-03-01T09:00:00+01:00. Without +01:00 the time is in UTC.',
  required: false,
});
export const phone = Property.ShortText({
  displayName: 'To',
  description: 'One phone number with a plus sign and the country code, such as +12025550123.',
  required: true,
});
export const sendingNumber = Property.Dropdown({
  displayName: 'Sending Number',
  description:
    'The WhatsApp number the message leaves from. Leave it empty for the default number of your project. You can also give the ID of a number from an earlier step.',
  auth: galantisEngineAuth,
  required: false,
  refreshers: [],
  options: async ({ auth }) => {
    if (!auth) return nothing('Connect your account first.');
    try {
      const { data } = await call<{ data: SendingNumber[] }>(auth.secret_text, { path: '/sending-numbers' });
      const live = data.filter(({ state }) => state === 'live');
      if (live.length === 0) return nothing('No WhatsApp number yet. Connect one at https://console.engine.galantis.com.');
      return { disabled: false, options: live.map((one) => ({ label: nameOf(one), value: one.id })) };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return nothing(
        error.status === 403
          ? 'This key needs the right connections:read to show your numbers, and a key with full access has it. The ID of a number works without it.'
          : error.message,
      );
    }
  },
});
export const channel = Property.StaticDropdown({
  displayName: 'Channel',
  description: 'Leave it empty for both.',
  required: false,
  options: {
    options: [
      { label: 'Email', value: 'email' },
      { label: 'WhatsApp', value: 'whatsapp' },
    ],
  },
});
export const goOn = Property.Checkbox({
  displayName: 'Go On When Refused',
  description:
    'Galantis Engine can take a message and still refuse it, for example because the address bounced before. When this is off, the step fails and shows why. When it is on, the next step finds the reason in its fields reason and fix.',
  required: false,
  defaultValue: false,
});
export const reference = Property.ShortText({
  displayName: 'Reference',
  description:
    'A name of your own for this message, such as an order number and what the message is about. Within 24 hours, this person gets one message per reference from this step, also from another run. When it is empty, one run sends the same message once. Put no personal data in it.',
  required: false,
});

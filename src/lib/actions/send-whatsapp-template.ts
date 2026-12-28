import { createAction, DynamicPropsValue, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { call, given, idOf, Refusal } from '../common/client';
import * as props from '../common/props';
import { send, timeOf } from '../common/send';

export const sendWhatsAppTemplate = createAction({
  auth: galantisEngineAuth,
  name: 'send_whatsapp_template',
  displayName: 'Send WhatsApp Template',
  description: 'Sends a template that WhatsApp approved, also to a person who did not write to you.',
  audience: 'both',
  aiMetadata: {
    description:
      'Start a WhatsApp conversation with an approved template and its values. Within 24 hours after the person wrote, Send WhatsApp Text sends free words. The same words to the same person go once in 24 hours. To send them again, give another reference.',
    idempotent: true,
  },
  props: {
    to: props.phone,
    template: Property.Dropdown({
      auth: galantisEngineAuth,
      displayName: 'Template',
      description: 'The approved templates of your project.',
      required: true,
      refreshers: [],
      options: async ({ auth }) => {
        if (!auth) return { disabled: true, options: [], placeholder: 'Connect your account first' };
        const page = await call<{ data: Template[] }>(auth.secret_text, {
          path: '/templates',
          query: { status: 'approved' },
        }).catch((error) => {
          if (error instanceof Refusal) return error;
          throw error;
        });
        if (page instanceof Refusal) return props.nothing(page.message);
        if (page.data.length === 0) return props.nothing('No approved template yet. Make one at https://console.engine.galantis.com.');
        return { disabled: false, options: page.data.map((one) => ({ label: `${one.name} (${one.language})`, value: one.id })) };
      },
    }),
    values: Property.DynamicProperties({
      auth: galantisEngineAuth,
      displayName: 'Template Values',
      required: false,
      refreshers: ['template'],
      props: async ({ auth, template }) => {
        const fields: DynamicPropsValue = {};
        if (!auth || !template) return fields;
        for (const one of detailsOf(await readTemplate(auth.secret_text, template))) {
          fields[nameOf(one)] = Property.ShortText({
            displayName: one.label,
            description: one.fallback ? `Leave it empty for '${one.fallback}'.` : '',
            required: !one.fallback,
          });
        }
        return fields;
      },
    }),
    sending_number: props.sendingNumber,
    send_at: props.sendAt,
    go_on: props.goOn,
    reference: props.reference,
  },
  async run(context) {
    const input = context.propsValue;
    const template = await readTemplate(context.auth.secret_text, input.template);
    const variables = Object.fromEntries(
      Object.entries(
        given(Object.fromEntries(detailsOf(template).map((one) => [one.picked, input.values?.[nameOf(one)]]))),
      ).map(([name, value]) => [name, String(value)]),
    );
    return await send({
      context,
      body: {
        to: input.to.trim(),
        channel: 'whatsapp',
        category: template.category === 'utility' ? 'transactional' : template.category,
        template: { name: template.name, language: template.language },
        ...(Object.keys(variables).length > 0 ? { variables } : {}),
        ...given({ channel_account_id: input.sending_number, scheduled_at: timeOf(input.send_at) }),
      },
    });
  },
});

const readTemplate = (key: string, id: unknown) => call<Template>(key, { path: `/templates/${idOf(id, 'Template')}` });
const nameOf = (one: Detail) => String(one.picked).slice('send.'.length);

/** The details of a template that a send fills in: those whose name starts with `send.`. */
function detailsOf(template: Template): Detail[] {
  const own = [template.header_placeholder, ...(template.placeholders ?? [])].filter(
    (one): one is Detail => String(one?.picked ?? '').startsWith('send.'),
  );
  return own.filter((one, at) => own.findIndex((each) => each.picked === one.picked) === at);
}

type Detail = { picked: string; label: string; fallback?: string | null };
type Template = {
  id: string;
  name: string;
  language: string;
  category: string;
  header_placeholder?: Detail | null;
  placeholders?: Detail[];
};

import { createAction, Property } from '@activepieces/pieces-framework';
import { galantisEngineAuth } from '../auth';
import { API, call, Method } from '../common/client';
import { keyOf } from '../common/send';

const METHODS: Method[] = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'];

/** Their own helper sends the key to any address a flow names. This one calls our API alone. */
export const customApiCall = createAction({
  auth: galantisEngineAuth,
  name: 'custom_api_call',
  displayName: 'Custom API Call',
  description: 'Calls any address of the Galantis Engine API, with the key of your connection.',
  audience: 'human',
  props: {
    method: Property.StaticDropdown({
      displayName: 'Method',
      required: true,
      defaultValue: 'GET',
      options: { options: METHODS.map((value) => ({ label: value, value })) },
    }),
    path: Property.ShortText({
      displayName: 'Path',
      description: `What comes after ${API}, such as /contacts.`,
      required: true,
    }),
    query: Property.Object({ displayName: 'Query Parameters', required: false }),
    body: Property.Json({ displayName: 'JSON Body', required: false }),
    reference: Property.ShortText({
      displayName: 'Reference',
      description:
        'A name of your own for this call, such as an order number. Within 24 hours, this step makes the call once per reference. When it is empty, one run makes the same call once.',
      required: false,
    }),
  },
  async run(context) {
    const { method, query, body } = context.propsValue;
    const path = context.propsValue.path.trim().replace(API, '');
    if (!/^\/[^/]/.test(path)) throw new Error("'Path' starts with one slash, such as /contacts.");
    const parameters = Object.entries(query ?? {}).map(([name, value]) => [name, String(value)]);
    const result = await call(context.auth.secret_text, {
      method,
      path,
      query: Object.fromEntries(parameters),
      ...(method === 'GET'
        ? {}
        : { body, idempotencyKey: keyOf({ context, body: { to: `${method} ${path}`, body } }), once: true }),
    });
    return { body: result ?? null };
  },
});

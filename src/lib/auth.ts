import { PieceAuth } from '@activepieces/pieces-framework';
import { call } from './common/client';

export const galantisEngineAuth = PieceAuth.SecretText({
  displayName: 'API Key',
  description: `1. Open [API keys](https://console.engine.galantis.com/api-keys) in the Galantis Engine console.
2. Make a key with full access, as an Owner or an Admin. A key that can only send starts no flows.
3. Copy the key and paste it here.

A sandbox key reaches nobody, so you can use it to try your flow.`,
  required: true,
  validate: async ({ auth }) => {
    try {
      await call(auth, { path: '/auth/credential' });
      return { valid: true };
    } catch (error) {
      return { valid: false, error: (error as Error).message };
    }
  },
});

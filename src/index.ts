import { createPiece } from '@activepieces/pieces-framework';
import { PieceCategory } from '@activepieces/shared';
import { customApiCall } from './lib/actions/custom-api-call';
import { findMessage } from './lib/actions/find-message';
import { findReceivedMessage } from './lib/actions/find-received-message';
import { replyToEmail } from './lib/actions/reply-to-email';
import { sendEmail } from './lib/actions/send-email';
import { sendWhatsAppTemplate } from './lib/actions/send-whatsapp-template';
import { sendWhatsAppText } from './lib/actions/send-whatsapp-text';
import { galantisEngineAuth } from './lib/auth';
import { emailBounced, messageDelivered } from './lib/triggers/message-events';
import { messageReceived } from './lib/triggers/message-received';

export const galantisEngine = createPiece({
  displayName: 'Galantis Engine',
  description: 'Send email and WhatsApp, and start a flow when a message is delivered or bounces',
  auth: galantisEngineAuth,
  minimumSupportedRelease: '0.88.2',
  logoUrl: 'https://www.galantis.com/engine/integrations/galantis-engine.png',
  categories: [PieceCategory.COMMUNICATION],
  authors: ['Galantis'],
  actions: [
    sendEmail,
    replyToEmail,
    sendWhatsAppTemplate,
    sendWhatsAppText,
    findMessage,
    findReceivedMessage,
    customApiCall,
  ],
  triggers: [messageReceived, messageDelivered, emailBounced],
});

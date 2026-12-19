import { PieceAuth, Property } from '@activepieces/pieces-framework';
import { listPage, type Send } from './api/netlicensing';
import { createSend, DEFAULT_BASE_URL, type Connection } from './api/transport';

const description = `
Connect with a NetLicensing **API key**:

1. Sign in to the [NetLicensing Management Console](https://ui.netlicensing.io).
2. Create an API key (**Tokens**, type **API Key**) and copy its number.

Give the key the least powerful [role](https://netlicensing.io/wiki/security) that covers your flows. The webhook trigger needs the **Admin** role. Never use your account password here.
`;

export const netLicensingAuth = PieceAuth.CustomAuth({
  description,
  required: true,
  props: {
    apiKey: PieceAuth.SecretText({
      displayName: 'API Key',
      required: true,
    }),
    baseUrl: Property.ShortText({
      displayName: 'Base URL',
      description: 'Change only for a dedicated, Enterprise or Agent endpoint.',
      required: false,
      defaultValue: DEFAULT_BASE_URL,
    }),
    allowHttp: Property.Checkbox({
      displayName: 'Allow Unencrypted HTTP',
      description:
        'Send the API key over http, for example to a NetLicensing Agent in a trusted network.',
      required: false,
      defaultValue: false,
    }),
  },
  validate: async ({ auth }) => {
    try {
      // Every key role may list products, so validation-only keys pass too.
      await listPage(createSend(auth), 'product', 'list', 0);
      return { valid: true };
    } catch (error) {
      return { valid: false, error: (error as Error).message };
    }
  },
});

/** The connection as actions, triggers and dropdowns receive it. */
export type NetLicensingConnection = { props: Connection };

export function sendFor(auth: unknown): Send {
  const props = (auth as NetLicensingConnection | undefined)?.props;
  if (!props?.apiKey) throw new Error('Select a NetLicensing connection first');
  return createSend(props);
}

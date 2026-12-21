/**
 * Not the shared `createCustomApiCallAction`: that one adds the API key to any
 * absolute URL, and cannot send the form-encoded bodies NetLicensing expects.
 */
import { createAction, Property } from '@activepieces/pieces-framework';
import { redactSecrets, toParams, type ApiRequest, type Send } from '../api/netlicensing';
import { netLicensingAuth, sendFor } from '../auth';

export async function customRequest(
  send: Send,
  method: ApiRequest['method'],
  path: string,
  params: Record<string, unknown>,
  failsafe: boolean,
) {
  const relative = path.trim().replace(/^\/+/, '');
  // A "." or ".." segment, also written as %2e, would step out of the Base URL.
  const steps = relative.split('/').some((part) => /^(\.|%2e){1,2}$/i.test(part));
  if (!relative || steps || /^[a-z][a-z0-9+.-]*:/i.test(relative) || /[?#\\]/.test(relative)) {
    throw new Error(
      'Enter a path below the Base URL, for example product. Put query parameters in Parameters.',
    );
  }
  // An empty value is sent, which clears a field; a row without a name is not.
  const named = Object.fromEntries(Object.entries(params).filter(([name]) => name));
  if (Object.values(named).some((value) => String(value).includes('secret=***'))) {
    throw new Error('A value holds a masked webhook secret (***). Enter the full address');
  }
  // "once": a GET such as sendorderconfirmation has a side effect and must not be repeated.
  const { status, body } = await send({
    method,
    path: relative,
    params: toParams(named),
    once: true,
  });
  let parsed = body;
  try {
    if (typeof body === 'string' && body) parsed = JSON.parse(body);
  } catch {
    // Not JSON, for example a rendered pricing table.
  }
  parsed = redactSecrets(parsed);
  if (status >= 400 && !failsafe) {
    throw new Error(`NetLicensing request failed (HTTP ${status}): ${JSON.stringify(parsed)}`);
  }
  return { status, body: parsed };
}

export const customApiCall = createAction({
  auth: netLicensingAuth,
  name: 'custom_api_call',
  displayName: 'Custom API Call',
  description:
    'Call any endpoint of the NetLicensing REST API. The answer comes back as it is, including token private keys and payment provider secrets: only the secrets of webhook addresses are hidden.',
  audience: 'human',
  props: {
    method: Property.StaticDropdown<ApiRequest['method'], true>({
      displayName: 'Method',
      required: true,
      defaultValue: 'GET',
      options: {
        options: (['GET', 'POST', 'DELETE'] as const).map((m) => ({ label: m, value: m })),
      },
    }),
    path: Property.ShortText({
      displayName: 'Path',
      description: 'Relative to the Base URL of the connection, for example product or licensee/I123',
      required: true,
    }),
    params: Property.Object({
      displayName: 'Parameters',
      description:
        'Query parameters for GET and DELETE, form fields for POST. An empty value is sent, which clears a field.',
      required: false,
    }),
    failsafe: Property.Checkbox({
      displayName: 'No Error on Failure',
      required: false,
      defaultValue: false,
    }),
  },
  async run({ auth, propsValue }) {
    const { method, path, params, failsafe } = propsValue;
    return await customRequest(sendFor(auth), method, path, params ?? {}, failsafe === true);
  },
});

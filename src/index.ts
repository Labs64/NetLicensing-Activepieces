import { createPiece } from '@activepieces/pieces-framework';
import { PieceCategory } from '@activepieces/shared';
import { customApiCall } from './lib/actions/custom-api-call';
import { operationActions } from './lib/actions';
import { netLicensingAuth } from './lib/auth';
import { netLicensingEvent } from './lib/triggers/event';

/** The NetLicensing icon, inline so that the piece needs no image host. */
const LOGO = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path fill="#8d2f12" d="M0 0h200v200H0z"/><path fill="#fff" d="M94.4 0h13.5v200H94.4z"/><path fill="#fff" d="M57 55.8h88.4v88H57z"/><path fill="#f19518" d="M71 70.5h60.5v59H71z"/></svg>',
).toString('base64')}`;

export const netlicensing = createPiece({
  displayName: 'NetLicensing',
  description:
    'Software license management: validate licenses and manage products, licensees and licenses',
  logoUrl: LOGO,
  authors: ['Labs64'],
  categories: [PieceCategory.DEVELOPER_TOOLS],
  minimumSupportedRelease: '0.82.0',
  auth: netLicensingAuth,
  actions: [...operationActions, customApiCall],
  triggers: [netLicensingEvent],
});

# NetLicensing for Activepieces

Official [Activepieces](https://www.activepieces.com) piece for
[Labs64 NetLicensing](https://netlicensing.io): validate licenses and manage
products, licensees and licenses in your flows, without code.

- **61 actions** covering the NetLicensing REST API, plus **Custom API Call**
- **1 trigger** for NetLicensing webhook events
- Dropdowns for products, modules, templates, licensees, licenses and more

## Install

The piece is not in the Activepieces piece library yet. On a self-hosted
instance, a platform admin can upload it:

```sh
npm ci
npm run build
```

Then in Activepieces open **Platform Admin → Pieces → Install Piece**, choose
**Packed Archive (.tgz)** and select `dist/activepieces-piece-netlicensing-<version>.tgz`.

## Connect

Create an API key in the [NetLicensing Management Console](https://ui.netlicensing.io)
(**Tokens**, type **API Key**). Never use your account password.

| Field | Value |
| --- | --- |
| API Key | the number of the API key token |
| Base URL | keep the default; change it only for a dedicated, Enterprise or Agent endpoint |
| Allow Unencrypted HTTP | off, unless a NetLicensing Agent in a trusted network has no https |

Give each connection the least powerful
[role](https://netlicensing.io/wiki/security) that works. Each action's
description names the lowest role it needs.

| Role | For |
| --- | --- |
| `ROLE_APIKEY_LICENSEE` | validation, license transfer and shop links |
| `ROLE_APIKEY_ANALYTICS` | also reading all entities |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules and templates |
| `ROLE_APIKEY_ADMIN` | everything, including the trigger |

## Actions

| Resource | Actions |
| --- | --- |
| Product | Create, Get, List, Update, Delete, Resolve Promo Code |
| Product Module | Create, Get, List, Update, Delete, Render Pricing Table |
| License Template | Create, Get, List, Update, Delete |
| Licensee | Create, Get, List, Update, Delete, Activate, Deactivate, Validate, Transfer Licenses |
| License | Create, Get, List, Update, Delete, Activate, Deactivate |
| Bundle | Create, Get, List, Update, Delete, Obtain |
| Token (shop link, API key, …) | Create, Get, List, Delete |
| Transaction | Create, Get, List, Update, Send Order Confirmation (sends a real e-mail) |
| Notification (webhook) | Create, Get, List, Update, Delete |
| Payment Method | Get, List, Update |
| Report | Get |
| Utility | List Countries, Currencies, License Types, Licensing Models |

### How the forms behave

- **Update** changes only the fields you fill in. To clear a field, add it to
  **Custom Properties** with an empty value.
- **Custom Properties** sends any other property of the entity.
- **List** returns 50 results unless you set **Limit** or **Return All**
  (up to 10,000).
- **Validate Licensee** returns `validations`, keyed by product module number,
  and `ttl`. **Module Parameters** carries what some licensing models need,
  such as a Session ID (Floating) or a Node Secret (Node-Locked). Use
  **Dry Run** to check without saving anything.
- **Custom API Call** takes a path below the Base URL, never a full URL, so the
  API key cannot be sent elsewhere. POST parameters are sent form-encoded.

## Trigger: New Event

Starts a flow on **License Created**, **Licensee Created**, **Warning Level
Changed** or **Payment Transaction Processed**.

- The connection needs an **Admin** API key.
- Activepieces must be reachable from the internet over HTTPS. NetLicensing
  refuses `localhost` and private network addresses.
- Publishing the flow registers a notification named `Activepieces <flow id>`
  with a random secret in its URL; disabling the flow removes it. Deliveries
  without the secret start no run. A notification created by hand therefore
  does not work with this trigger.
- NetLicensing does not sign its notifications, so treat the body as untrusted:
  before acting on it, read the entity again with a **Get** action.

The output is `event`, `body`, `headers`, `query` and `receivedAt`.

## Security notes

- The number of an API Key token *is* the key. **Get Token** and **List
  Tokens** return it, and it then appears in the flow's run history. Tokens are
  deliberately not offered in a dropdown.
- Requests verify TLS certificates and time out after 30 seconds. HTTP 429 is
  retried; gateway errors and network failures are retried for reads only.

## Develop

Node.js 22.12 or later, and Docker for the local instance.

```sh
npm ci
npm run check         # typecheck, unit tests, build, load the bundle
npm run local:up      # Activepieces on http://localhost:8080
npm run local:install # build and install the piece there
npm run local:smoke   # end to end, against a stand-in for NetLicensing
npm run local:down
```

The sign-in for the local instance is in the generated `.env`. To try the
trigger with the real service, expose port 8080 through an HTTPS tunnel, set
`AP_FRONTEND_URL` in `.env` to that address, run `npm run local:up` again and
publish the flow. A tunnel puts your local instance on the internet: close it
when you are done.

| Path | Contents |
| --- | --- |
| `src/lib/api/` | REST API: requests, responses, paging, errors, retries. No Activepieces imports |
| `src/lib/actions/` | One action per operation, generated from `OPERATIONS`, and Custom API Call |
| `src/lib/common/` | Form fields and dropdowns |
| `src/lib/triggers/` | Webhook trigger |
| `test/` | Unit tests with a fake `fetch` |

To add an operation, add it to `OPERATIONS` and `executeOperation`, give it its
fields, and add its request to the table in `test/actions.test.ts`. Action
names are stored in users' flows: never rename a released one.

## Resources

- [NetLicensing REST API](https://netlicensing.io/wiki/restful-api)
- [NetLicensing notifications](https://netlicensing.io/wiki/notifications)

## License

[Apache-2.0](LICENSE)

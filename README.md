<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Piece for Activepieces

Official [Activepieces](https://www.activepieces.com) piece for [Labs64 NetLicensing](https://netlicensing.io), a Licensing as a Service platform for software vendors.

[![CI](https://github.com/Labs64/NetLicensing-Activepieces/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Labs64/NetLicensing-Activepieces/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@labs64/piece-netlicensing)](https://www.npmjs.com/package/@labs64/piece-netlicensing)
[![Downloads](https://img.shields.io/npm/dm/@labs64/piece-netlicensing)](https://www.npmjs.com/package/@labs64/piece-netlicensing)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Activepieces](https://img.shields.io/badge/Activepieces-NetLicensing-6E41E2)](#install)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

| When | Use |
|---|---|
| a customer pays in your shop or CRM | **Create Licensee**, then **Create License** |
| a customer should buy or renew | **Create Token** of type Shop, then send its `shopURL` |
| your software needs a license check | **Validate Licensee** |
| a payment is refunded | **Deactivate License** |
| a license is running out | trigger **New Event** with *Warning Level Changed* |

## Install

In Activepieces, a platform admin opens **Platform Admin → Pieces → Install Piece** and enters the npm package name:

```
@labs64/piece-netlicensing
```

If your server cannot reach npm, build the archive (Node.js 22.12 or later) and upload `dist/labs64-piece-netlicensing-<version>.tgz` as **Packed Archive** instead:

```sh
git clone https://github.com/Labs64/NetLicensing-Activepieces.git
cd NetLicensing-Activepieces
npm ci && npm run build
```

## Quickstart

1. Add the action **Validate Licensee** to a flow and create a connection with your [API key](#connect).
2. Enter your customer's number in **Licensee Number**.
3. Turn on **Dry Run** and test the step.

```json
{
  "validations": { "M001": { "productModuleNumber": "M001", "valid": true } },
  "ttl": "2026-12-13T00:00:00.000Z"
}
```

Branch on `validations.M001.valid` with a **Router** step, and treat anything but `true` as not licensed. Some licensing models report `valid` per feature.

## Connect

Create an API key in the [NetLicensing Console](https://ui.netlicensing.io/#/settings) and give it the least powerful [role](https://netlicensing.io/wiki/security) that works:

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validation, license transfer, promo codes, Shop and Action tokens, reading products and licenses, getting a licensee |
| `ROLE_APIKEY_ANALYTICS` | also reading the other records (not tokens, notifications or payment methods), reports, pricing tables, order confirmations |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including event triggers, tokens, notifications, payment methods and changing transactions |

Each action names the role it needs. Change **Base URL** only for a dedicated or Enterprise endpoint, or a NetLicensing Agent. **Allow Unencrypted HTTP** is only for an Agent without https in a trusted network.

## Actions

| Resource | Actions |
|---|---|
| Product | Create, Get, List, Update, Delete, Resolve Promo Code |
| Product Module | Create, Get, List, Update, Delete, Render Pricing Table |
| License Template | Create, Get, List, Update, Delete |
| Licensee (your customer) | Create, Get, List, Update, Delete, Activate, Deactivate, Validate, Transfer Licenses |
| License | Create, Get, List, Update, Delete, Activate, Deactivate |
| Bundle | Create, Get, List, Update, Delete, Obtain |
| Token (shop link, API key, action) | Create, Get, List, Delete |
| Transaction | Create, Get, List, Update, Send Order Confirmation (sends a real email) |
| Notification (webhook) | Create, Get, List, Update, Delete |
| Payment Method | Get, List, Update |
| Report | Get |
| Utility | List Countries, Currencies, License Types, Licensing Models |
| Any other request | Custom API Call |

AI agents cannot call actions that hand out keys, redirect data or payments, or destroy records: tokens, deletes, Transfer Licenses, creating or changing notifications, Update Payment Method and Custom API Call.

## Trigger

**New Event** starts a flow on *License Created*, *Licensee Created*, *Warning Level Changed* or *Payment Transaction Processed*.

- It needs an Admin key and a public HTTPS address; NetLicensing refuses `localhost` and private networks.
- Publishing the flow registers a [notification](https://netlicensing.io/wiki/notifications) with a random secret in its address, and disabling the flow removes it. Calls without the secret start no run.
- The output holds `event` and the payload in `body`, for example `body.entities.Licensee[0].number`, `body.entities.License[0].number` or `body.entities.Transaction[0].number`.
- NetLicensing does not sign notifications, may deliver one twice or not at all, and may not send *Licensee Created* for licensees created through its API. Read the record again before you act on it.

## Validation

Some [licensing models](https://netlicensing.io/wiki/licensing-models) need input. Add it under **Module Parameters**, with the number of the product module:

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Action (check out or check in) |
| Node-Locked | Node Secret, if the module's secret mode is Client |
| Pay-per-Use | Used Quantity (records uses) or Reserve Quantity, never both |

- A validation can start a trial or use up sessions and quota. **Dry Run** prevents that.
- An unknown licensee is created, also in a dry run, if you set the product and it allows auto-creation.
- Reuse a result until its `ttl` to save API calls. A change takes effect at the next validation.

## Good to know

- **Update** changes only the fields you fill in. To clear a field, add it to **Custom Properties** with an empty value.
- **List** returns 50 entries unless you set **Limit** or **Return All** (at most 10,000). If a field that narrows the list is filled from a step that returned nothing, the action fails instead of listing everything.
- NetLicensing documents only a few list filters. The live API also applies parent numbers and, for most lists, `active` (checked on 2026-12-22), so they are sent too. Any other property is compared here after reading the list, which takes more requests. Use **Custom Filters** for those.
- To make **Create License** safe to repeat, set **Number** to an ID of your source, such as the payment ID: a second run then fails instead of creating another license.
- **Transfer Licenses** needs a source licensee that is marked for transfer. NetLicensing deletes the source afterwards.
- **Force Cascade** on a delete also deletes everything that depends on the record. Deleting cannot be undone.
- Dates are ISO 8601, such as `2026-10-30T12:00:00Z`.
- The number of an API key token *is* the key. Token actions return it, so it appears in the flow's run history.
- Payment methods are returned without the payment provider's credentials. **Custom API Call** returns answers unchanged, including such secrets.

## Errors

You see NetLicensing's own message, with a hint for these:

| Status | Meaning |
|---|---|
| 400 | invalid request, or the record does not exist |
| 401, 403 | wrong API key, or its role is too limited. A 403 without a message means the request was blocked, for example for a local webhook address |
| 402 | your plan does not include the operation |
| 429 | too many requests; it says nothing about the license. The step fails and says how long to wait |

Reads are retried after network errors and 502, 503 and 504. Writes are not, because they might apply twice.

## Development

Docker Compose starts a local Activepieces with the piece installed. See [CONTRIBUTING](CONTRIBUTING.md).

## Related

- [NetLicensing REST API](https://netlicensing.io/wiki/restful-api)
- [NetLicensing node for n8n](https://github.com/Labs64/n8n-nodes-netlicensing)
- [NetLicensing integration for Make](https://github.com/Labs64/NetLicensing-Make)
- [NetLicensing integration for Zapier](https://github.com/Labs64/NetLicensing-Zapier)

## Support

Report bugs and ask questions in [GitHub Issues](https://github.com/Labs64/NetLicensing-Activepieces/issues).

## License

[Apache License 2.0](LICENSE). Built and maintained by [Labs64](https://www.labs64.com).

<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Piece for Activepieces

Official [Activepieces](https://www.activepieces.com) piece for [Labs64 NetLicensing](https://netlicensing.io), a Licensing as a Service platform for software vendors.

[![CI](https://github.com/Labs64/NetLicensing-Activepieces/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Labs64/NetLicensing-Activepieces/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Activepieces](https://img.shields.io/badge/Activepieces-NetLicensing-6E41E2)](#install)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

Validate licenses in your flows, and manage products, customers and licenses without writing code. For example:

| When | Actions |
|---|---|
| a customer pays in your shop or CRM | **Create Licensee**, then **Create License** |
| you want a customer to buy or renew | **Create Token** of type Shop, then send the link by email |
| your software needs a license check | **Validate Licensee** |
| a payment is refunded | **Deactivate License** |
| a license is running out | the **New Event** trigger with *Warning Level Changed* |

## Install

The piece is not in the Activepieces piece library yet. On a self-hosted instance, a platform admin can upload it.

1. Build the archive. You need [Node.js](https://nodejs.org) 22.12 or later.

   ```sh
   git clone https://github.com/Labs64/NetLicensing-Activepieces.git
   cd NetLicensing-Activepieces
   npm ci
   npm run build
   ```

2. In Activepieces, open **Platform Admin → Pieces → Install Piece**.
3. Choose **Packed Archive (.tgz)** and select `dist/activepieces-piece-netlicensing-<version>.tgz`.

## Quickstart

Check whether a customer may use your product:

1. Create an [API key](#connect) in the [NetLicensing Management Console](https://ui.netlicensing.io).
2. Add the **NetLicensing** action **Validate Licensee** to a flow.
3. Create a connection and paste the API key.
4. Enter your customer's number in **Licensee Number**, for example `customer-42`.
5. If NetLicensing should create unknown customers for you, choose the **Product**. Licensee auto-create must be enabled for it.
6. Turn on **Dry Run**, so that the test starts no trial and uses no quota, and test the step. An unknown customer is still created if you chose a product in step 5.

The step returns one entry per product module:

```json
{
  "validations": {
    "M001": { "productModuleNumber": "M001", "valid": true }
  },
  "ttl": "2026-12-13T00:00:00.000Z"
}
```

It also returns `licensee` and `infos` (messages, such as warnings) when NetLicensing sends them. On the demo account it sent the licensee with **For Offline Use**, not for a plain dry run.

Which other fields a module returns depends on its [licensing model](https://netlicensing.io/wiki/licensing-models); some report `valid` per feature. Branch on `validations.M001.valid` with a **Router** step, and treat anything but `true` as not licensed.

## Connect

Create an API key in the [NetLicensing Management Console](https://ui.netlicensing.io) (**Tokens**, type **API Key**). Never use your account password.

| Field | Value |
| --- | --- |
| API Key | the number of the API key token |
| Base URL | keep the default; change it only for a dedicated, Enterprise or Agent endpoint |
| Allow Unencrypted HTTP | off, unless a NetLicensing Agent in a trusted network has no https |

## API keys

Give each connection the least powerful [API key role](https://netlicensing.io/wiki/security) that works. Each action's description names the role it needs.

| Role | For |
| --- | --- |
| `ROLE_APIKEY_LICENSEE` | validation, license transfer, promo codes, Shop and Action tokens, reading products and licenses, getting a licensee |
| `ROLE_APIKEY_ANALYTICS` | also reading and listing the other entities (not tokens, notifications or payment methods), lookups, reports, pricing tables and order confirmations |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including the trigger, tokens, notifications, payment methods and writing transactions |

## Actions

61 actions cover the NetLicensing REST API, plus **Custom API Call**.

| Resource | Actions |
| --- | --- |
| Product | Create, Get, List, Update, Delete, Resolve Promo Code |
| Product Module | Create, Get, List, Update, Delete, Render Pricing Table |
| License Template | Create, Get, List, Update, Delete |
| Licensee (your customer) | Create, Get, List, Update, Delete, Activate, Deactivate, Validate, Transfer Licenses |
| License | Create, Get, List, Update, Delete, Activate, Deactivate |
| Bundle | Create, Get, List, Update, Delete, Obtain |
| Token (shop link, API key, action) | Create, Get, List, Delete |
| Transaction | Create, Get, List, Update, Send Order Confirmation |
| Notification (webhook) | Create, Get, List, Update, Delete |
| Payment Method | Get, List, Update |
| Report | Get |
| Utility | List Countries, Currencies, License Types, Licensing Models |

**Send Order Confirmation** sends a real email.

AI agents cannot call the token actions, **Delete**, **Transfer Licenses**, **Create** and **Update Notification**, **Update Payment Method** or **Custom API Call**: these hand out keys, decide where data and payments go, or destroy records. In a flow they work as usual.

## Trigger

**New Event** starts a flow on **License Created**, **Licensee Created**, **Warning Level Changed** or **Payment Transaction Processed**.

- The connection needs an **Admin** API key.
- Activepieces must be reachable from the internet over HTTPS. NetLicensing refuses `localhost` and private network addresses.
- Publishing the flow registers a [notification](https://netlicensing.io/wiki/notifications) named `Activepieces <flow id>` with a random secret in its URL; disabling the flow removes it. Testing the trigger in the editor registers a second notification, named `Activepieces <flow id> (test)`, and removes it when the test ends; the published flow's notification is left alone. Deliveries without the secret start no run. A notification created by hand therefore does not work with this trigger.
- NetLicensing does not sign its notifications, so treat the body as untrusted: before acting on it, read the entity again with a **Get** action.
- NetLicensing may not send *Licensee Created* for licensees created through its API.
- A delivery whose body does not name one of the chosen events in `entities.Event[0].name` starts no run.
- NetLicensing does not guarantee delivery and may deliver a notification twice. Make steps that create or charge something safe to repeat.

The output is `event`, `body`, `headers`, `query` and `receivedAt`. Numbers you are likely to need:

| Value | Field |
|---|---|
| new licensee | `body.entities.Licensee[0].number` |
| new license, and its licensee | `body.entities.License[0].number`, `body.entities.License[0].licensee` |
| shop transaction | `body.entities.Transaction[0].number` |

## Common tasks

| To | Use | Set |
|---|---|---|
| check access | Validate Licensee | licensee number |
| list a customer's licenses | List Licenses | **Licensee** |
| sell a license after a payment | Create License | licensee and license template |
| let a customer buy or renew | Create Token | **Token Type** `Shop` and licensee number, then send them the returned `shopURL` |
| block a customer | Deactivate Licensee | licensee |
| revoke one license or feature | Deactivate License | license |
| give access back | Activate Licensee or Activate License | the same entity |
| move licenses to another customer | Transfer Licenses | set **Marked for Transfer** on the source first; NetLicensing then deletes the source |
| sell several licenses at once | Obtain Bundle | bundle and licensee number |
| check a promo code | Resolve Promo Code | product and promo code |

A change takes effect the next time the customer validates. An application that caches the result keeps it until its `ttl`.

## Validation

Some licensing models need input. Add it under **Module Parameters**, with the number of the product module it applies to:

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Action (`checkOut` or `checkIn`), both required; Max Checkout Validity in seconds |
| Node-Locked | Node Secret, required when the module's secret mode is Client |
| Pay-per-Use | Used Quantity (records uses) or Reserve Quantity, never both |

**Dry Run** checks without starting trials or using sessions or quota. NetLicensing still creates an unknown licensee if **Product** allows it: leave that empty to save nothing. To save API calls, reuse a result until its `ttl`.

## Working with fields

- **Update** actions change only the fields you fill in. To clear a field, add it to **Custom Properties** with an empty value. **Remove All Volume Discounts** clears the discounts of a product.
- **Custom Properties** sends your own properties, and any other property of the entity.
- **List** returns 50 results unless you set **Limit** or **Return All** (up to 10,000). **Limit** can be at most 10,000. If a field that narrows the list, such as **Licensee**, is filled from a step that returns nothing, the action fails instead of listing everything.
- **Custom Filters** takes name and value pairs. NetLicensing applies only a few filters and ignores the others: `active` (not for license templates, transactions, tokens or payment methods), `tokenType` for tokens, and the parent numbers, such as `productNumber`. The step matches every other name itself, against the value NetLicensing sends, such as `49.90`; it then reads the list 100 entries at a time, so it costs more requests, and it stops after 10,000 entries.
- Dropdowns need a key that may list those records (see the table above); otherwise map the number. They show the first 1,000 entries; type to search. Licensee Number in **Validate Licensee** is free text.
- **Delete** returns `{"deleted": true}`. **Force Cascade** also deletes everything that depends on the entity.
- Dates are ISO 8601, such as `2026-10-30` or `2026-10-30T12:00:00Z`. A price above 0 needs a currency.
- **Custom API Call** takes a path below the Base URL, never a full URL, so the API key cannot be sent elsewhere. POST parameters are sent form-encoded, and an empty value clears a field. Only the secrets of trigger webhooks are masked in its answer: token private keys and payment provider secrets come back as they are, and then appear in the flow's run history.

## Errors

The step fails with NetLicensing's own message.

| Status | Meaning |
|---|---|
| 400 | invalid request, or the entity does not exist |
| 401, 403 | wrong API key, or its role is too limited. A 403 without a message means the request was blocked, for example for a local webhook address |
| 402 | your plan does not include the operation |
| 429 | too many requests at once; it says nothing about the license |

Requests time out after 30 seconds. A 429 is retried only if `Retry-After`, in seconds or as a date, is 30 seconds or less. NetLicensing sends 300 seconds, so the step fails and says how long to wait; use the retry settings of your flow. Reads are also retried after network errors and 502, 503 and 504; writes are not, because they might apply twice.

To make **Create License** safe to repeat, set **Number** to an ID of your source, such as the payment ID: a second attempt fails instead of creating another license.

## Security notes

- The number of an API Key token *is* the key. **Create**, **Get** and **List Tokens** return it, and it then appears in the flow's run history. Tokens are deliberately not offered in a dropdown, and their private key is left out of the output.
- A payment method returns its number, whether it is active and its public properties (`paypal.subject`, `stripe.publishableKey`, `stripe.userId`). The keys that give access to your payment provider are left out.
- Requests verify TLS certificates, also if other code in the same process has switched verification off. Redirects are not followed.

## Related

- [REST API reference](https://netlicensing.io/wiki/restful-api)
- [NetLicensing node for n8n](https://github.com/Labs64/n8n-nodes-netlicensing)
- [NetLicensing integration for Make](https://github.com/Labs64/NetLicensing-Make)
- [NetLicensing integration for Zapier](https://github.com/Labs64/NetLicensing-Zapier)
- [NetLicensing Client for JavaScript](https://github.com/Labs64/NetLicensingClient-javascript)

## Contributing

See [CONTRIBUTING](CONTRIBUTING.md).

## Bugs and Feedback

For bugs, questions and discussions please use the [GitHub Issues](https://github.com/Labs64/NetLicensing-Activepieces/issues).

## License

[Apache License 2.0](LICENSE). Built and maintained by [Labs64](https://www.labs64.com).

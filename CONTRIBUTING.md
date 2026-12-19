# Contributing

## Develop

You need Node.js 22.12 or later, and Docker for the local instance.

```sh
npm ci
npm run check         # typecheck, unit tests, build, load the bundle
npm run local:up      # Activepieces on http://localhost:8080
npm run local:install # build and install the piece there
npm run local:smoke   # end to end, against a stand-in for NetLicensing
npm run local:down
```

The sign-in for the local instance is in the generated `.env`; do not commit it.

To try the trigger with the real service, expose port 8080 through an HTTPS tunnel, set `AP_FRONTEND_URL` in `.env` to that address, run `npm run local:up` again and publish the flow. A tunnel puts your local instance on the internet: close it when you are done.

## Dependency overrides

`@activepieces/shared` pins versions with known vulnerabilities, and the build inlines them into the piece. `overrides` in `package.json` replaces them: `expr-eval`, which has no fixed release, with [`expr-eval-fork`](https://www.npmjs.com/package/expr-eval-fork), and `nanoid` with a patched version. Remove an override once `shared` no longer needs it.

## Layout

| Path | Contents |
| --- | --- |
| `src/lib/api/` | REST API: requests, responses, paging, errors, retries. No Activepieces imports |
| `src/lib/actions/` | One action per operation, generated from `OPERATIONS`, and Custom API Call |
| `src/lib/common/` | Form fields and dropdowns |
| `src/lib/triggers/` | Webhook trigger |
| `test/` | Unit tests with a fake `fetch` |

## Adding an operation

1. Add it to `OPERATIONS` and `executeOperation`, and give it its fields.
2. Add its request to the table in `test/actions.test.ts`.
3. Update the action count in `scripts/verify.mjs`, and the Actions table in [README.md](README.md).

Action names are stored in users' flows: never rename a released one.

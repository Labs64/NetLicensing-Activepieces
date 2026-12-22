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

## Release

Start the **Release** workflow on `main` with a version (`0.1.0`) or `patch`, `minor` or `major`: a removed or renamed action or field is major, a new one minor, a fix a patch ([piece versioning](https://www.activepieces.com/docs/build-pieces/piece-reference/piece-versioning)).

It runs CI, including the smoke test in a local Activepieces, publishes the built piece (`dist/package`) to npm with provenance, then commits the version, tags it and creates the GitHub release. A version with a hyphen, such as `0.2.0-beta.1`, gets the npm tag `next`. If the push fails after npm has published, commit the version, tag it and create the GitHub release by hand: npm does not accept the same version twice.

### Set up once

Publishing uses npm [trusted publishing](https://docs.npmjs.com/trusted-publishers), so the workflow needs no token. npm can add a trusted publisher only to a package that exists, so publish a placeholder by hand, from a clean checkout:

```sh
npm login
npm ci
npm version 0.0.1 --no-git-tag-version
npm run build
npm publish ./dist/package
git checkout package.json package-lock.json
```

Then, on npmjs.com under the package's **Settings > Trusted publishing**, add GitHub Actions with:

| Field | Value |
| --- | --- |
| Organization or user | `Labs64` |
| Repository | `NetLicensing-Activepieces` |
| Workflow filename | `release.yml` |
| Environment name | `npm-publish` |
| Allowed actions | also tick **npm publish** |

The first successful publish must follow within 2 days, so run the release right away.

## Dependency overrides

The Activepieces packages pin versions with known vulnerabilities, and the build inlines them into the piece. `overrides` in `package.json` replaces them: `expr-eval`, which has no fixed release, with [`expr-eval-fork`](https://www.npmjs.com/package/expr-eval-fork), and `deepmerge-ts`, `nanoid`, `semver` and `zod` with patched versions. Remove an override once the packages no longer need it. `npm audit` still reports `ai` and `@ai-sdk`, which come with `pieces-framework` but are not part of the built piece.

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

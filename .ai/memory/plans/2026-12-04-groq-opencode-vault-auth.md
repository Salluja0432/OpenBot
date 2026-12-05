# Plan: Groq credentials for OpenCode ACP

- **Date**: 2026-12-04
- **Status**: proxy/profile and ACP environment isolation implemented on feature branch; Groq production access intentionally gated pending dedicated sandbox and verification
- **Branch**: `feat/groq-opencode-vault-auth`
- **Context**: OpenCode supports Groq as a provider through its `GROQ_API_KEY` environment variable. OpenBot's ACP profile currently isolates OpenCode in private XDG directories, but its credential path only understands the legacy OpenCode `auth.json` handoff. The owner needs a secure way to save a Groq key without placing it in the parent process environment or exposing it to other agents.

## Goal

Keep the Groq key in OpenBot's vault and use a loopback-only fixed-destination proxy. OpenCode receives only a short-lived random proxy token; the raw key is read by the trusted proxy for each request. ACP subprocesses receive an explicit OS environment allowlist instead of the full parent environment.

## Scope

**Includes**
- Store one Groq API key in the existing encrypted vault under `groq.apiKey`.
- Add owner-only API endpoints to inspect whether the key is saved, save it, and delete it. Never return the key.
- Add a password-style field in Settings > Engines with save/remove actions and a saved/not-configured state.
- Run a loopback-only proxy with a fixed Groq upstream, exact endpoint allowlist and revocable random session tokens.
- Inject only the opaque proxy token and loopback base URL into OpenCode model discovery and ACP sessions.
- Remove the owner's OpenCode `auth.json` handoff and use private HOME/XDG/APPDATA directories.
- Scrub ambient variables from ACP processes and helper commands; profile credentials are explicit opt-ins.
- Keep production proxy-session creation disabled until the dedicated OpenCode container/VM and MCP bridge are implemented and verified.
- Add synthetic unit/route/UI tests for persistence, owner authorization, no readback, and process isolation.
- Document the provider setup and the model identifier format.

**Out of scope**
- Creating or requesting a Groq account/API key; any live Groq request or inference.
- Billing, payment methods, plan upgrades, or any non-zero-spend action.
- Changing Groq data-retention/ZDR settings; those remain controlled by the account owner.
- Changing other ACP providers, replacing OpenCode, adding a generic credential manager, or enabling local inference.
- Modifying the upstream `sanlega/OpenBot` repository, merging, tagging, releasing, or installing the result.

## Acceptance criteria

1. Given an owner request, the API can save a non-empty key into the vault, report only `saved: true`, and delete it; no API response contains the key.
2. Given a non-owner/remote request, credential reads and writes are rejected by the existing owner guard.
3. If explicitly enabled after sandbox verification, OpenCode receives only a random revocable proxy token; the raw vault key is used only by the fixed-destination proxy.
4. ACP subprocesses and helper commands do not inherit arbitrary parent environment secrets; credentials are explicitly scoped.
5. OpenCode does not import the owner's `auth.json` and uses private HOME/XDG/APPDATA directories.
6. With the current security gate closed, no production Groq proxy session is issued and Groq model IDs are not advertised.
7. The proxy binds only to 127.0.0.1, authorizes a random session token and forwards only approved Groq routes over HTTPS.
5. Settings > Engines lets the owner enter, save and remove the key using a password field; it never fetches or displays the secret.
6. Tests use synthetic keys only and make no network request to Groq.

## Design

- The core route owns the HTTP surface and accesses `CoreContext.vault`; the key is not stored in settings or process-wide environment.
- The server owns a loopback-only proxy with a fixed `https://api.groq.com` upstream and an exact route allowlist. It reads the vault key per approved request and never gives the raw key to OpenCode.
- OpenCode receives a random proxy token, private HOME/XDG/APPDATA paths, and no owner `auth.json` contents. ACP child processes inherit only an OS-variable allowlist plus explicitly provided profile credentials.
- The UI remains read/remove-only while the security gate is closed; production Groq sessions are not issued yet.
- **Remaining blocker:** ACP still runs on the Windows host as the same user. Scrubbing environment variables and using a proxy do not prevent a same-user agent from reading host files or vault resources. A dedicated container/VM with restricted mounts, network controls and an MCP bridge is mandatory before using a real key.

## Tasks

- [x] Add the owner-only Groq credential route and route tests (save, status, remove, authorization, no secret readback).
- [x] Extend the OpenCode profile to accept revocable proxy sessions and private per-engine Windows paths.
- [x] Add a loopback-only fixed-upstream proxy with synthetic fake-fetch tests.
- [x] Scrub ambient environment secrets from ACP children and helper CLIs.
- [x] Remove the owner's OpenCode `auth.json` handoff.
- [x] Gate production Groq session issuance and disable UI key entry pending the dedicated isolated runner.
- [x] Wire the getter from the OpenBot vault in provider bootstrap; test that the selected OpenCode profile gets it without making it global.
- [x] Add the Settings > Engines password field and UI tests for saving/removal/status.
- [x] Update the README with Groq/OpenCode setup and the model identifier convention.
- [x] Add D-038 and update STATE/session memory after static source review.
- [ ] Run formatting, lint, typecheck, relevant tests and full CI where available.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A key accidentally enters model context or persisted configuration | Keep it in the vault; pass only as child-process env; assert it is absent from prompts/config/API responses. |
| Another ACP engine receives an ambient parent secret | ACP subprocesses inherit only an OS allowlist; credentials must be explicitly passed by their selected profile. |
| An OpenCode child abuses the proxy token | The session token is random, revocable and limited to fixed Groq endpoints, but remains available to the agent during its session. |
| The agent reads the vault or host files directly | **Not solved by the proxy.** ACP still runs as the Windows user. The production gate remains closed until a dedicated container/VM, restricted mounts/network and MCP bridge pass isolation tests. |
| OpenCode model discovery does not recognize the env var | Exercise the actual `opencode models` command environment using an injected test runner; keep live API calls out of CI. |
| UI or API inadvertently echoes the secret | Return only a boolean; assert responses omit the synthetic key. |
| Existing CLI auth behavior regresses | Preserve the existing OpenCode auth and private XDG setup; test legacy behavior alongside the new optional key. |

## Verification

- Unit tests for the OpenCode profile environment and vault getter.
- Route tests with an in-memory vault and synthetic key.
- UI tests against a mocked transport.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` are **not executed** in this environment; the available GitHub connection is read/write API only, without a repository shell/runtime.
- The latest GitHub Actions query for the branch commit returned no workflow runs and no combined commit statuses; there is no CI result to report.
- A static source review was performed and synthetic tests were added, but they are not equivalent to executed tests.
- No real Groq API request is part of verification.
- Production Groq session issuance and UI key entry remain disabled until the dedicated sandbox/MCP bridge is verified.

# Plan: Groq credentials for OpenCode ACP

- **Date**: 2026-12-04
- **Status**: in progress
- **Branch**: `feat/groq-opencode-vault-auth`
- **Context**: OpenCode supports Groq as a provider through its `GROQ_API_KEY` environment variable. OpenBot's ACP profile currently isolates OpenCode in private XDG directories, but its credential path only understands the legacy OpenCode `auth.json` handoff. The owner needs a secure way to save a Groq key without placing it in the parent process environment or exposing it to other agents.

## Goal

Let the owner save a Groq API key once in OpenBot and use Groq models through the existing OpenCode ACP engine, while keeping the key out of prompts, normal settings, logs, and all non-OpenCode agent processes.

## Scope

**Includes**
- Store one Groq API key in the existing encrypted vault under `groq.apiKey`.
- Add owner-only API endpoints to inspect whether the key is saved, save it, and delete it. Never return the key.
- Add a password-style field in Settings > Engines with save/remove actions and a saved/not-configured state.
- Inject the vault value only through the OpenCode profile environment for `opencode models` and `opencode acp`.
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
3. Given a saved key, OpenCode's model-discovery process and ACP process receive `GROQ_API_KEY`; no prompt, OpenCode config JSON, log, event or other agent process receives the vault value.
4. Given no saved key, OpenCode starts as before and `GROQ_API_KEY` is absent from the generated profile environment.
5. Settings > Engines lets the owner enter, save and remove the key using a password field; it never fetches or displays the secret.
6. Tests use synthetic keys only and make no network request to Groq.

## Design

- The core route owns the HTTP surface and accesses `CoreContext.vault`; the key is not stored in `settings`, `engines.json` or process-wide environment.
- Server provider wiring supplies an async vault getter to the built-in OpenCode profile. The profile resolves the key when listing models and when launching an ACP process, so changes take effect without storing the value in the profile or config.
- The generic ACP driver already merges the selected profile's launch environment into that one child process. Other profiles do not receive this vault-derived variable.
- The UI only reads a boolean saved state. Saving and removing are explicit actions.

## Tasks

- [ ] Add the owner-only Groq credential route and route tests (save, status, remove, authorization, no secret readback).
- [ ] Extend the OpenCode profile and built-in profile registry with an async vault getter; test launch environment and absent-key behavior.
- [ ] Wire the getter from the OpenBot vault in provider bootstrap; test that the selected OpenCode profile gets it without making it global.
- [ ] Add the Settings > Engines password field and UI tests for saving/removal/status.
- [ ] Update the README with Groq/OpenCode setup and the model identifier convention.
- [ ] Add D-038 and update STATE/session memory after review; run formatting, lint, typecheck, relevant tests and full CI where available.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A key accidentally enters model context or persisted configuration | Keep it in the vault; pass only as child-process env; assert it is absent from prompts/config/API responses. |
| Another ACP engine inherits the key | Do not mutate parent `process.env`; construct the secret only in the OpenCode profile environment. Add a negative test on other profiles. |
| OpenCode model discovery does not recognize the env var | Exercise the actual `opencode models` command environment using an injected test runner; keep live API calls out of CI. |
| UI or API inadvertently echoes the secret | Return only a boolean; assert responses omit the synthetic key. |
| Existing CLI auth behavior regresses | Preserve the existing OpenCode auth and private XDG setup; test legacy behavior alongside the new optional key. |

## Verification

- Unit tests for the OpenCode profile environment and vault getter.
- Route tests with an in-memory vault and synthetic key.
- UI tests against a mocked transport.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` from repository root; CI matrix on the branch.
- No real Groq API request is part of verification.

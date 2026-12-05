# Session: Groq credential proxy and ACP environment isolation

- **Date**: 2026-12-04
- **Branch**: `feat/groq-opencode-vault-auth`
- **Repository**: `Salluja0432/OpenBot` (user-owned fork)
- **Upstream**: `sanlega/OpenBot` was not modified.

## Outcome

Prepared a Groq credential integration for the OpenCode ACP profile on an isolated branch. The change adds:

- Owner-only GET/PUT/DELETE routes for the Groq key, storing it as `groq.apiKey` in the existing encrypted vault and never returning its value.
- A password-style Settings > Engines field to save, replace and remove the key, with boolean-only status and input clearing after save.
- An async vault getter passed through provider bootstrap to the OpenCode ACP profile, which supplies `GROQ_API_KEY` only to `opencode models` and `opencode acp`.
- Synthetic tests for vault API behavior, owner authorization, key non-readback, provider getter isolation, OpenCode model discovery/launch, empty-key behavior, non-OpenCode built-in profiles, and UI interactions.
- README setup guidance, strict $0 caveat and credential inheritance warning.

## Security and operational limits

- The integration does not mutate the OpenBot parent `process.env`, prompts, OpenCode JSON config or the launch environment of other built-in ACP profiles.
- The raw key is not passed into the OpenCode process. However, ACP still launches on the Windows host as the same user; proxying and environment scrubbing do not prevent direct access to host/vault resources.
- The generic ACP driver no longer inherits arbitrary parent environment values; selected profiles must explicitly opt into their credential variables.
- OpenBot cannot inspect or enforce Groq billing tier. Strict R$0 use requires the Groq Free Plan with paid billing disabled.
- The app does not create a key, change ZDR, add a payment method or change plans.

## Verification status

- Source-level review of the edited files and their call paths was performed through GitHub.
- Route/profile/provider/UI test cases were added with synthetic keys only.
- Synthetic proxy, profile and environment-isolation test cases were added but not yet executed locally; no CI pass is claimed.
- The latest GitHub Actions workflow query and combined commit status returned no runs/checks. No CI pass is claimed.
- No real key was generated or stored, no Groq API request or inference was performed, and the production session gate/UI key entry are intentionally disabled pending the dedicated sandbox/MCP bridge.

## Next

Implement the dedicated OpenCode container/VM runner, restricted filesystem/network boundary and MCP stdio bridge. Only after isolation tests pass should the provider's `GROQ_ACP_SANDBOX_READY` gate and UI key-entry switch be enabled. Then run formatting, lint, typecheck and relevant tests in the Windows checkout.

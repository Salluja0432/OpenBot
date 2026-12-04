# Session: Groq credentials for OpenCode ACP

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
- OpenCode receives the key in its own process environment. Child commands launched by OpenCode may inherit it; do not approve untrusted commands or tools in OpenCode.
- The generic ACP driver already inherits ambient parent environment variables. If `GROQ_API_KEY` is configured globally outside this integration, other ACP engines can inherit it. Do not set the key globally.
- OpenBot cannot inspect or enforce Groq billing tier. Strict R$0 use requires the Groq Free Plan with paid billing disabled.
- The app does not create a key, change ZDR, add a payment method or change plans.

## Verification status

- Source-level review of the edited files and their call paths was performed through GitHub.
- Route/profile/provider/UI test cases were added with synthetic keys only.
- Test cases were **not executed**: the available connection did not provide a checkout shell or local Node/pnpm runtime.
- The latest GitHub Actions workflow query and combined commit status returned no runs/checks. No CI pass is claimed.
- No real key was generated or stored; no Groq API request, model inference, install, release or merge was performed.

## Next

Run formatting, lint, typecheck and the relevant test suites in an actual OpenBot checkout, then use the branch CI results for verification. Keep the branch isolated until a separate review decision.

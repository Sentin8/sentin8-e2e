# sentin8-e2e - Detailed Design Document

> Wire-level construction of the platform's E2E suite. Overview in
> `README.md`; the business framing in `BUSINESS.md`.

## 1. Scope & Context

The E2E suite is the platform's **user-truth plane**: it asserts what a
real browser + the real BFF proxy achieve. Its defining constraint
(AGENTS.md E2E rule) is also its architecture:

- **No direct database access** - no `psql`, no SQL, no direct writes.
- **No direct backend HTTP** (except the BFF proxy) - test state is
  built through real UI flows or `/proxy/sys/v1/...`,
  `/proxy/auth/v1/...`.
- **No bypassed authorization** - permissions are acquired through real
  flows (org creation grants org-admin); fixtures never insert roles.

```mermaid
graph TD
    PW["Playwright runner"] --> BROWSER["Browser context<br/>(per-test, isolated)"]
    BROWSER -->|"real UI"| UI["sentin8:web / auth-ui"]
    UI -->|"same origin"| BFF["Sentin8:BFF /proxy/…"]
    FIX["fixtures/<br/>page objects + auth helpers"] --> PW
    BFF --> SVC["platform services"]
```

## 2. Runtime Architecture

| Element | Role |
|---|---|
| `playwright.config.ts` | Browser/project matrix, base URL, retries, trace/video policies. |
| `fixtures/` | Page objects (locators, flows) + authenticated context helpers (device-flow-equivalent sign-in through the UI). |
| `tests/` | The suites: auth (sign-up/sign-in/MFA), org/env lifecycle, apps, admin surfaces. |
| `scripts/` | Run helpers; report plumbing. |

## 3. Test Data Lifecycle

1. **Clean state**: tests assume a booted platform (captain fleet + PG +
   Valkey); no fixture mutates the DB. The CLI's M2M workload rows
   (`cli-producer` etc.) are NOT fixture state - the platform's
   provision-on-boot pass converges them from the CLI's own
   `--print-registration` declaration (CLI DESIGN §4.2); after a
   `dev-destroy` reset a plain `make start` restores them.
2. **State construction**: every prerequisite is a real flow - sign-up,
   create org, create env, enable feature, assign role through UI.
3. **Teardown**: browser contexts are per-test; durable test artifacts
   (orgs/users) follow the suite's naming convention for operator
   cleanup.

## 4. Invariants

1. **UI + BFF proxy only** - a setup step impossible through UI/API is a
   product gap, filed as a backend story, never worked around with SQL.
2. **Authorization is earned like a user's** - no role/grant injection.
3. **No secrets in fixtures** - credentials from the environment.
4. **The suite runs against release-mode fleets** (debug fleets are the
   dev pipeline's domain).
5. **Configuration mirrors the fleet's** - the suite reads the SAME
   tree-root `.env` the fleet is booted from (`SENTIN8_DOMAIN`, resolved
   via `SENTIN8_REPO_ROOT`, `process.env` precedence). A hard-coded
   domain default is a defect: URLs are DERIVED, never assumed, and a
   missing `SENTIN8_DOMAIN` (nothing to derive from, nothing to guess)
   fails the run at configuration load - never mid-test.
6. **The CLI binary path derives from the tree, not the operator's
   machine** - `fixtures/testdata.ts` resolves `CLI_BIN` as
   `SENTIN8_CLI_BIN` (explicit override) → else the first existing of
   `{repo_root}/sentin8/sentin8-cli/target/{SENTIN8_CLI_PROFILE:-debug|release|debug}/sentin8-cli`
   (repo root from `SENTIN8_REPO_ROOT`, the same resolution as
   invariant 5). A hard-coded operator-absolute path is the same defect
   class as a hard-coded domain: it dies with `spawn ENOENT` on any other
   checkout or profile.
7. **CLI subprocesses inherit the fleet's TLS posture** - the CLI is a
   rustls client whose key-exchange offer must match the fleet's
   `SENTIN8_TLS_PQ_MODE` (the same tree-root `.env` the fleet is booted
   from, invariant 5). `runCli` injects the fleet TLS posture vars into
   every CLI child; without them a classical-postured fleet rejects the
   CLI's default PQ offer with a TLS `HandshakeFailure` - the CLI's
   `signup`/`call` fail as connection errors with no HTTP trace, and
   the fixture's "idempotent signup" silently leaves the persona
   nonexistent (the device flow then 401s its approval sign-in and
   times out). The suite's own `process.env` is NOT the channel: the
   operator's Playwright process is not a fleet boot and carries none
   of the fleet env.
8. **Semantics presence is not content presence** - `waitForFlutterSemantics`
   only waits for the FIRST `flt-semantics` node to exist (the shell:
   sidebar, breadcrumbs, header). SDUI page content (the service's admin
   cards/tables) lands asynchronously AFTER that, once
   `GET /v1/admin/ui/{page}` resolves and the canvas paints. Any test
   that asserts page content must therefore call `waitForFlutterContent`
   between `waitForFlutterSemantics` and `getFlutterTexts` - harvesting
   texts immediately after semantics-presence is a race that can return
   `0` on a slow paint and fail a healthy page. Asserting a page that
   may legitimately be empty (no rows yet) skips the texts assertion but
   keeps `waitForFlutterContent` for the page shell, relying on
   `strict.assertNoFailures()` for API errors.

9. **The sidebar is not the page** - `waitForFlutterContent` is satisfied by
   the persistent sidebar (System, Organization, Settings, one button per
   enabled service), which exists on every Dash screen. It therefore returns
   immediately after a route change while the content pane is still empty, so
   it cannot gate an assertion on the page body. `waitForMainContent` waits for
   a text-bearing semantics node whose box sits to the RIGHT of the sidebar
   (x >= 260px), which is where every SDUI and native page paints;
   `navigateToDashPage` calls it on both the sidebar path and the direct-URL
   fallback, so a caller's `getFlutterTexts()` assertion runs against a page
   that has actually rendered. An error card ("Failed to load", `ApiException`)
   ALSO paints right of the sidebar, so raw presence is not enough:
   `waitForMainContent` treats an error card like `waitForFlutterContent` does -
   one click on the SDUI page's own Retry affordance, then keep waiting - so a
   transient upstream 502 during a page load resolves through user-level
   recovery instead of consuming the test timeout.
10. **A disabled submit button is never clicked** - Flutter renders a form's
    submit button disabled until the form validates, and a synthetic click on a
    disabled button is swallowed. Retrying the click until the form validates
    fires a POST with a partially-populated body, which the service correctly
    rejects with 400 - the retry is what CREATES the error it was meant to
    survive. `waitForFlutterButtonEnabled` waits for the button to report
    itself enabled, then the click happens exactly once. `sduiCreateViaForm`
    applies this to every SDUI form, and `createOrganizationViaUI` applies it
    to the org form's `Create` button (whose gate is the name controller, which
    only commits on change/blur).
11. **A helper must not fire the action it was asked to reach** - a caller may
    pass the form's own URL (e.g. `#/auth/api-keys/new`) instead of its list
    page. On that page the create action's label is the form's submit label, so
    clicking it posts an empty body before any field is typed.
    `sduiCreateViaForm` detects an already-open form (the first field is
    present) and skips the action click.
12. **A token-only surface is authenticated with a token** - the push SSE
    stream lives on the service's own origin and takes a bearer token; the Dash
    session cookie is scoped to the dash origin and is anonymous there. A
    cookie-only request is correctly refused with 401, so testing that surface
    means presenting the device's real credential (`cliAccessToken`), not the
    browser's.
13. **Dash widgets are driven through the Flutter helpers** - a raw Playwright
    `getByText(...).click()` resolves to a `flt-semantics` text leaf, not the
    button node, and a raw `fill()` writes to the accessibility mirror instead
    of Flutter's editing host; either can leave the bound controller unchanged
    so the widget's handler returns early and no request is issued (the test
    then fails on a missing post-action assertion while every log shows no
    attempt). Dash specs therefore interact via `typeFlutterField` (focus the
    editing host, insert the value) and `clickFlutterButton` (click the centre
    of the `role=button` semantics node), never the raw input/click
    equivalents. A spec that asserts a request effect after an interaction must
    observe it through a post-action assertion, not the absence of an error.
14. **One headless resolution for every browser launch** - the suite launches
    browsers from four places: the Playwright project (`playwright.config.ts`),
    the ad-hoc harness (`newHarness`), the UI global setup
    (`tests/ui/global-setup.ts`), and the CLI device-flow approval
    (`fixtures/cli.ts`). All four resolve the run posture through the same
    `playwrightHeadless()` helper (`PLAYWRIGHT_HEADLESS=true` hides the
    browser); a hard-coded `headless: false` at any one site shows a window in
    a headless run and is a defect, not a local preference.
15. **An absent operator-provisioned artifact skips with its reason, and the
    gap is filed** - some prerequisites are fleet-level operator artifacts the
    suite cannot create through a product flow (a multi-GB model weight
    artifact enrolled in Sentin8:Infer). The model-dependent assertions skip
    with an explicit reason and the tests that need no artifact still run; the
    missing provisioning API is filed as a product story and never seeded with
    SQL or a direct DB write. This is the concrete form of invariant 1: a setup
    step the product cannot perform is a gap, not a workaround.
16. **A CLI spec exercises only operations the run's operator is entitled to**
    - the suite signs in as a per-run tenant operator (invariant 2:
    authorization is earned like a user's, never injected), and the operator
    boundary (`auth` hardening §3.23.1) keeps platform-operator authority out
    of tenant roles. `post`'s `sys`/`org`-scope gateway write is
    platform-admin-only (`sentin8-post/DESIGN.md` §4: sys/org gateway
    creation requires `sentin8:sys:admin`), so the post CLI spec creates an
    `env`-scope gateway in the run's own environment - the same `scope:
    Environment` choice the UI spec submits - and targets that env with
    `--env`. A spec that expects a platform-admin-only mutation from the
    tenant operator is a spec defect, not a grant to add.
17. **AI-driven journeys assert outcomes, not prose** - the AI-driven specs
    drive a real product path whose model step runs on the fleet's own
    runtime (`sentin8-infer` through Sentin8:AI's `infer` provider), and they
    assert structured output the product already validates: a Command Center
    turn's accepted draft revision, `open_questions` array, and preserved
    blueprint target, or a Responses turn's `output_text` and usage. They
    never match free-text model wording (prompt wording and sampling change
    it), use the deterministic argmax path (`temperature` omitted/0), and
    keep invariant 15's honest skip when no active model is enrolled - the
    model-dependent assertions skip with the explicit reason while the
    model-free registry/admin assertions still run.18. **A model-driven journey is the model choosing the steps, not the suite
    scripting them** - the agent-driven spec drives the Sentin8:AI agent loop
    (`POST /v1/conversations/{id}/turns` with an agent bound to the Command
    pipeline tools) and lets the MODEL decide which tool to call and in what
    order; the test asserts only the end state the product validates (the
    accepted draft revision, the immutable plan digest, the run reaching
    `verified`, the owner's service flag actually changed). It never asserts
    the model's tool-call sequence or prose, never pre-scripts the order, and
    keeps invariant 15's honest skip when no active chat model is enrolled
    (the agent turn cannot run without one). Approval of the plan stays a
    human decision even when the model proposes it: the suite supplies the
    second authorized operator the product's separation-of-duties rule
    requires, exactly as a user would.
## 5. Testing Strategy (of this repo)

- This repo IS the top of the platform test pyramid; its own "tests are
  the product". `pnpm run test:ui` is the single entry; the report is
  Playwright's.
- Suite granularity follows journeys (sign-up → first org → first app),
  not endpoint lists.

## 6. Open Questions

- Fleet-plane journeys (a provisioned machine's smoke via UI surfaces)
  carry the docker-macvlan scenario.

---

**Architecture & Design:** sentin8:e2e and its underlying concepts were designed by [Hamid Jahanzad](https://www.linkedin.com/in/hamidjahanzad/).

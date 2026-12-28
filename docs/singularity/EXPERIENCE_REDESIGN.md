# OMEGA Experience — migration 031 compatible redesign

This is an incremental presentation-layer patch for the post-unified source
(tree `2cde17e5c23400b46bc6898c29143666f6ae00a3`), not a new platform or
database. It does not change the 180-capability registry, model routing,
authorization, approval rules, encrypted persistence, local setup, voice
transport or execution APIs. No migration, dependencies or lockfile changes.

## Interface architecture

- The manager shell now has a searchable, categorized workspace rail, responsive
  navigation, workspace identity, real telemetry connection state and a Mission
  Control overview with counts derived from existing workspace data. The 26
  existing module destinations and their operations remain reachable. Shared
  surfaces, inputs, controls, data panels and focus states use the new design
  system. Existing specialist forms, reports and workflows retain their logic.
- The OMEGA workspace separates the center gallery, Cognitive Engine and
  artifacts/governance into tabbed views. Its 25 mapped Intelligence Centers
  plus the all-centers entry draw their counts and labels from the authorized
  catalog; each opens a scoped analysis workbench and the original evidence,
  versioning and review workflows. These are 25 access points to real shared
  tools, not claims of 25 independent production engines. Published branding
  remains supported in its original OMEGA scope.
- The Live Center has a dedicated conversation workspace: an interactive voice
  core with measured microphone level, dialogue transcript/composer, session
  timing and a separate settings, recognition and approval inspector.
  Pause/resume/end/finish/interrupt and the existing permission-gated business
  operations reuse the original handlers. The microphone meter is normalized
  relative activity, not a calibrated sound-pressure measurement. No synthesized
  fake audio activity or pretend latency is displayed. The page stacks these
  regions at narrower widths.
- The public landing page, isolated demo, customer and employee dashboards and
  sign-in surfaces use the same visual system and preserve their original role
  gates and operational entry points.

## Installation on the existing local workspace

Stop the existing foreground `nexus-start` with Ctrl-C and verify that port 3000
has no listener before restarting. Do not delete any database lock or data
directory while another process is using it.

```sh
cd ~/Desktop/nexus-company-source
git apply --check ~/Downloads/nexus-omega-experience-redesign.patch
git apply ~/Downloads/nexus-omega-experience-redesign.patch
npm run check
npm run infra:verify
npm test
nexus-start
```

Migration 031 is unchanged; there is no new migration to run and existing
local service settings, database and secrets remain intact. In another terminal,
`curl -fsS http://127.0.0.1:3000/health/ready` and open the usual local URL.
Use Command-Shift-R on macOS if the browser has cached the previous interface.

## Verification

The three new React/JSDOM tests exercise navigation route coverage, selection
and filtering, actual voice-start/stop callbacks and bounded microphone display,
and all 25 catalog centers with scoped tool selection and directory return.
The original test files are unchanged. The extended Playwright smoke script
checks horizontal overflow in the selected center and Live Center at 1440,
768 and 390 pixels. On a machine with Chromium installed, run:

```sh
node --import tsx scripts/verify-singularity-interface.mjs
```

Optional `CHROME_BIN` selects a particular browser binary; optional
`QA_SCREENSHOTS` selects a screenshot directory. The script uses an isolated
in-memory fixture, not live accounts or the production database.

### Manual browser and device checks

- Verify desktop, tablet and mobile navigation and visible focus states.
- Visit all 25 centers and inspect their authorized tools and evidence; return
  to the directory, switch tabs, and verify published workspace appearance.
- Open the Live Center and start a session; verify microphone activity, actual
  transcript, recorded timings, settings, pause, resume, interruption and end.
- Test real conversational quality, echo, endpoint detection and different
  languages using the installed audio hardware and models. The redesign does not
  alter recognition, turn-taking algorithms or provider behavior; actual
  natural conversation quality and full duplex remain unverified.
- Verify public demo segregation and the customer/employee portal navigation.


### Actual validation in the engineering workspace

| Command/check | Actual result |
| --- | --- |
| `npm run check` (after final UI and new tests) | Passed |
| `npm run infra:verify` | Passed, static infrastructure only |
| `npm test` (original 270-test suite) | 270 total, 268 passed, 0 failed, 2 skipped, 242.800 s |
| `node --import tsx --test tests/omega-experience.test.ts` | 3 passed, 0 failed, 0 skipped |
| Targeted existing served React client/authentication regression after final UI changes | 1 passed, 0 failed |
| Extended Playwright smoke script | Blocked: Chromium launcher is present but actual binary is absent (exit 127); no visual or viewport claims |
| Clean baseline / patch apply check | Verified against independent Git archive of post-unified baseline |

The original 270 tests and their assertions have not been edited. Together with
the three new tests, coverage is 273 test cases (271 passed across the two
runs, two skipped, no failures). The original suite skipped real PostgreSQL
worker concurrency and Chromium virtual-authenticator testing in this
environment. The full original suite commenced before the three new tests
were added; this is not a claimed single combined 273-test run. No live AI
provider, voice hardware or mail delivery was used by this UI increment.

### Local screenshot correction

After the user ran the complete redesigned suite on macOS (273 cases, 272
passed, 0 failed, 1 skipped), screenshots exposed a legacy CSS collision.
The global `aside` fixed-position and mobile-hide rules were also applied to
the Live Center's inspector and demo sidebar. Restrict those legacy selectors
to the personal navigation rail; keep the inspector inside its grid at all
sizes. Override the legacy light selected navigation palette, inherit dark
prose tokens, explicitly set readable transcript/service card colors, and
restyle the customer service hero. Clarify that the memory turn setting is a
limit, not an observed number of remembered turns.

The added JSDOM CSS regression checks computed inspector positioning,
contrasting selected navigation, transcript and both ends of the service tile
gradient (at least 4.5:1). The extended Playwright script asserts that each
Live Center panel lies within the grid and does not overlap the other panels.
These checks do not claim visual browser rendering or actual audio quality.
No database migration or runtime change. The 273 prior tests are preserved;
run the complete suite locally for the new total of 274. The four targeted
interface tests passed; the browser binary is unavailable in this environment.

### Shared dialog contrast correction

The Mac screenshot revealed a white legacy `.sheet` over a dark workspace.
All shared dialogs now receive an explicit dark surface and semantic control
colors, including account switching, invitation, booking, settings and Ask Nexus.
The separate administrative verification dialog receives its own theme even
when mounted outside the workspace. The same legacy control styling covers
personal, sign-in and onboarding surfaces. No login/approval logic, data,
credentials, dependencies or migrations are changed. The added regression
checks real computed CSS contrast of representative dialog controls (4.5:1
minimum), including selected rows, validation errors and reauthentication.
The five targeted interface tests passed; the 274 prior regression tests
are preserved, with one addition (275 expected). Full regression and visual
verification on the user's browser remain to be run for this increment.

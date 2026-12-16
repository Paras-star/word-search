# Word Hunt PostHog analytics

This document records the current implementation, privacy decisions, verification
history, and limits for future changes to analytics. The source of truth for the
event contract is `services/analyticsEvents.ts`; check it before changing this
document.

## Integration

- SDKs: `posthog-react-native@5.2.4` and `posthog-js@1.460.0`.
- Cloud: PostHog US cloud, whose documented ingestion host is
  `https://us.i.posthog.com`. The app reads the runtime host from
  `EXPO_PUBLIC_POSTHOG_HOST`; its configured value was not read during this
  documentation pass.
- Project ID: `821922`, supplied by the project owner. It is not present in app
  source and was not checked against the PostHog dashboard.
- Configuration variable names are `EXPO_PUBLIC_POSTHOG_KEY` and
  `EXPO_PUBLIC_POSTHOG_HOST`. Do not put their values in documentation, source
  control, logs, or screenshots.

## Architecture

- React Native resolves `services/analyticsAdapter.native.ts`; the web build
  resolves `services/analyticsAdapter.web.ts`. Keep platform-specific SDK setup
  separate.
- `context/AnalyticsConsentProvider.tsx` loads the choice through
  `services/analyticsConsentStorage.ts`. The Settings screen exposes the
  “Share game activity” switch in `components/AudioSettingsModal.tsx`.
- The first-launch Terms and Conditions notice has its own AsyncStorage
  acceptance flag. The shared app gate waits for both that flag and analytics
  consent to hydrate before it mounts game routes.
- Accepting the notice saves Terms acceptance first, then grants analytics
  through `AnalyticsConsentProvider`. The analytics choice remains a separate
  AsyncStorage preference. A later Settings opt-out remains saved and is not
  overridden by the Terms acceptance flag.
- Analytics stays off until a saved analytics preference grants it. On a new
  installation, accepting the first-launch notice grants analytics; returning
  players with no Terms flag see the notice once after updating.
- `services/analytics.ts` queues a small number of validated events during
  initialization, blocks capture without consent, and serializes opt-in/opt-out
  transitions. `services/analyticsEvents.ts` rejects event names, missing or
  extra properties, and values outside the allowed rules.
- Native and web SDKs retain their pseudonymous distinct/device IDs and session
  IDs. The app does not call `identify()` or attach a name, email, or account
  identifier. The web SDK is configured with `person_profiles: 'never'`; native
  captures disable person-profile processing.
- Native events use the SDK's persistent file queue. Opt-out prevents new
  captures but does not purge previously queued events; an offline event may be
  delivered after reconnection or restart. The web SDK has no public queue purge
  API, so requests already queued in the current page may still drain. The
  Settings copy discloses that offline queued events may arrive after opt-out.

## Privacy configuration and decisions

- A first-launch acceptance grants analytics, while the Settings switch can
  disable it later. The Terms acceptance flag and analytics preference are
  independent; never infer a later analytics choice from the Terms flag.
- Opt-out blocks new application events and calls the platform SDK's opt-out
  API. It does not guarantee deletion or cancellation of events already queued
  by the SDK.
- Session Replay is disabled in both adapters. Web autocapture, pageviews,
  pageleave capture, and exception capture are disabled. Native app lifecycle,
  push-subscription, push-open, rage-click, and automatic exception capture are
  disabled.
- Web `before_send` removes URL, referrer, path, host, and session-entry fields
  (including query-bearing session-entry URLs). It also removes device model,
  name, manufacturer, type, OS/browser versions, local timezone/locale, screen
  dimensions, and GeoIP properties. `disableDeviceModel: true` disables the
  web SDK's high-entropy model lookup. Coarse OS/browser names, pseudonymous
  identifiers, and session IDs remain.
- Native `customAppProperties` keeps only app version and OS name.
  `before_send` removes device model, name, manufacturer, type, OS version,
  local timezone/locale, screen dimensions, and GeoIP properties. Pseudonymous
  identifiers and session IDs remain.
- Native PostHog uses `disableGeoip: true`. Web adds `$geoip_disable: true` to
  each captured event. These controls prevent GeoIP enrichment such as country,
  coordinates, and GeoIP timezone; they do not prevent the analytics server
  from receiving the request's IP address.
- The project owner reports that project-level IP anonymization has been
  enabled. This setting was not independently checked against PostHog during
  this documentation pass; that review remains outstanding.
- IP anonymization and GeoIP disabling are separate controls. Project-level IP
  settings govern whether PostHog stores the request IP. The SDK/event flag
  governs GeoIP enrichment. Disabling enrichment does not, by itself, anonymize
  or discard the request IP.
- Do not add names, emails, account IDs, advertising IDs, or Session Replay.

The detailed queue and URL behavior is also recorded in
[`analytics-privacy.md`](./analytics-privacy.md).

## Allowlisted events and properties

The app accepts only these event names and exact property sets. Empty properties
means the event carries no app-defined event properties.

| Event | Allowed app-defined properties |
| --- | --- |
| `app_opened` | None |
| `analytics_consent_granted` | None |
| `onboarding_completed` | None |
| `mode_selected` | `mode`: `classic` or `time` |
| `puzzle_started` | `mode`; `puzzle_type`: `standard`, `onboarding`, or `daily` |
| `puzzle_completed` | `mode`; `puzzle_type`; `duration_seconds` |
| `puzzle_abandoned` | `mode`; `puzzle_type`; `elapsed_seconds` |
| `daily_puzzle_started` | None |
| `daily_puzzle_completed` | `duration_seconds` |
| `endless_session_started` | None |
| `endless_session_ended` | `duration_seconds` |
| `hint_used` | `game_mode`: `classic`, `time`, or `endless` |
| `shuffle_used` | None |
| `rewarded_ad_requested` | `placement` |
| `rewarded_ad_impression` | `placement` |
| `rewarded_ad_earned` | `placement` |
| `rewarded_ad_failed` | `placement`; `reason` |
| `coins_earned` | `amount`; `source` |
| `coins_spent` | `amount`; `source` |
| `dumpling_awarded` | `source` |
| `dumpling_collected` | `source`; `duplicate` |

Allowed `placement` values are `home-coins`, `puzzle-hints`, `results-coins`,
`endless-hints`, and `endless-shuffle`. Allowed ad failure reasons are
`unavailable`, `closed`, `error`, `save_failed`, `timeout`, and `cancelled`.
Allowed coin sources are `onboarding`, `daily_puzzle`, `puzzle_completion`, and
`rewarded_ad`; `coins_spent.source` is `treasure_chest`. Reward sources are
`puzzle_completion` and `treasure_chest`. Durations are safe integers from 0
through 86,400 seconds; coin amounts are safe integers from 1 through 100,000.
`dumpling_collected.duplicate` must be Boolean.

The event contract and value constraints are implemented in
[`services/analyticsEvents.ts`](../services/analyticsEvents.ts). Current event
call sites are in `app/game.tsx`, `app/endless.tsx`, `app/mode.tsx`,
`app/reward.tsx`, `app/treasure-chest.tsx`, `app/index.tsx`, and
`services/ads.native.ts`. Startup and consent-granted events are emitted by
`services/analytics.ts`.

## Verification record

- Current automated verification: `node --test tests/analytics.test.cjs
  tests/firstLaunchTerms.test.cjs` passed all 25 tests;
  `pnpm --filter @workspace/word-hunt run typecheck` passed; the production web
  export completed. The tests cover consent gating, first-launch acceptance,
  restart/update persistence, the allowlist, adapter configuration, metadata
  filtering, and native offline queue behavior.
- Historical manual check reported by the project owner: real events appeared
  in PostHog Preview for Classic Mode, onboarding, hints, dumpling rewards,
  coins, and Endless Hunt. The owner also reported testing opt-out and seeing no
  new gameplay events afterward. This historical Preview check is not recorded
  in checked-in test artifacts and was not independently repeated during this
  documentation pass.
- Automated opt-out coverage in the repository confirms that new captures are
  blocked after opt-out; it does not independently verify production delivery
  or PostHog Preview data.

## Outstanding verification

- Test saved consent after restarting the app.
- Verify production web event delivery.
- Verify native Android and iOS behavior on physical devices.
- Review project-level IP anonymization independently in PostHog.
- Verify remaining event types and properties in PostHog Preview.

## Development restrictions

- Keep first-launch consent and the later Settings opt-out behavior unchanged
  unless the owner explicitly requests a product-policy change.
- Do not enable Session Replay or add OpenTelemetry.
- Do not change gameplay, scoring, rewards, ads, or onboarding as part of
  analytics work.
- Do not build, deploy, publish, commit, or push unless the owner explicitly
  requests it.

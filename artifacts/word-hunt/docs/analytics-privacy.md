# Word Hunt analytics privacy behavior

- Analytics requires a saved or newly granted preference. Accepting the
  first-launch Terms and Conditions notice grants analytics; the separate
  Settings preference can disable it later and remains disabled across launches.
  The Terms acceptance flag never overrides a later opt-out. Only events that
  pass the app's explicit schema are captured.
- Web PostHog events pass through the SDK's supported `before_send` hook. It
  removes URL, referrer, path, host, and session-entry properties, including
  `$session_entry_url`, plus device details such as model, manufacturer,
  name, screen dimensions, locale, timezone, and OS/browser versions. The web
  SDK also disables its device-model lookup. Coarse `$os` and `$browser` values,
  pseudonymous IDs, and session IDs remain available for analytics.
- Native PostHog events use the supported `before_send` hook to remove device
  name, manufacturer, model, screen dimensions, locale, timezone, OS version,
  and GeoIP properties. `customAppProperties` limits automatically collected
  app metadata to app version and OS name. Pseudonymous IDs and session IDs
  remain available.
- Both adapters disable GeoIP enrichment: native uses `disableGeoip: true` and
  web marks each event with `$geoip_disable: true`. This prevents PostHog from
  adding GeoIP-derived country, coordinates, or timezone to those events. The
  app cannot stop the analytics server from receiving the network request's IP
  address; PostHog's project settings control whether that IP is retained.
- PostHog uses a persistent pseudonymous identifier. The app does not require a
  name, email, or account.
- The installed `posthog-react-native@5.2.4` SDK has no supported pending-event
  queue purge API. `optOut()` blocks new queue entries, but already queued events
  remain eligible for delivery after reconnection or app restart. `reset()` also
  explicitly preserves the event queue, and `flush()` sends it. The app does
  not call `reset()`, `flush()`, or `shutdown()` on opt-out.
- The installed `posthog-js@1.460.0` SDK has no public request-queue purge API.
  Opt-out prevents new captures, but requests already queued in the current
  page may still drain, including through the SDK's unload transport. The
  consent text discloses that offline queued events may arrive after opt-out.
- PostHog hosts must use HTTPS except for loopback HTTP hosts in development
  builds. Host URLs containing embedded credentials are rejected.

The native queue behavior is covered by a test against the installed PostHog
core: an event captured while online consent is active, left queued during an
offline flush, then followed by opt-out, is still delivered after a simulated
restart and reconnection. The same test confirms that the SDK remains opted out
and does not capture new events.

# Word Hunt analytics privacy behavior

- Analytics is optional and starts disabled. Only events that pass the app's
  explicit schema are captured after a saved or newly granted choice.
- Web PostHog events pass through the SDK's supported `before_send` hook. It
  removes URL, referrer, path, host, and session-entry properties from event
  properties, including `$session_entry_url`. This preserves the app's
  allowlisted gameplay properties while preventing route query parameters from
  being sent.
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

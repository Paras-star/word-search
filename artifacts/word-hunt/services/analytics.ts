import * as adapter from './analyticsAdapter';
import {
  validateAnalyticsEvent,
  type AnalyticsEventName,
  type AnalyticsEventProperties,
  type AnalyticsEventPayload,
} from './analyticsEvents';

const MAX_PENDING_EVENTS = 100;
let consentGranted = false;
let initialized = false;
let appOpenedCaptured = false;
let consentGrantedCaptured = false;
let generation = 0;
let activation: Promise<boolean> | null = null;
let adapterTransitions: Promise<void> = Promise.resolve();
let pendingEvents: AnalyticsEventPayload[] = [];

export type AnalyticsConsentSource = 'app_startup' | 'user_action';

function enqueueAdapterTransition(operation: () => Promise<boolean>): Promise<boolean> {
  const next = adapterTransitions.then(operation, operation);
  adapterTransitions = next.then(() => {}, () => {});
  return next;
}

function readConfig(): { key: string; host: string } | null {
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  const host = process.env.EXPO_PUBLIC_POSTHOG_HOST;
  if (!key || !host) return null;
  try {
    const parsedHost = new URL(host);
    if (parsedHost.username || parsedHost.password) return null;
    const developmentHttp = process.env.NODE_ENV === 'development'
      && parsedHost.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(parsedHost.hostname);
    if (parsedHost.protocol !== 'https:' && !developmentHttp) return null;
  } catch {
    return null;
  }
  return { key, host };
}

function capture(payload: AnalyticsEventPayload): void {
  if (!consentGranted || !initialized) return;
  try {
    adapter.captureAnalyticsEvent(payload.event, payload.properties);
  } catch {
    // Analytics failures must not reach game state, rewards, or navigation.
  }
}

export function trackAnalyticsEvent<Event extends AnalyticsEventName>(
  event: Event,
  properties: AnalyticsEventProperties[Event],
): void {
  // Launch events are emitted only by the saved-consent startup path below.
  if (!consentGranted || event === 'app_opened') return;
  const payload = validateAnalyticsEvent(event, properties);
  if (!payload) return;
  if (initialized) {
    capture(payload);
    return;
  }
  if (activation && pendingEvents.length < MAX_PENDING_EVENTS) pendingEvents.push(payload);
}

/** Starts analytics only after the separately persisted preference grants consent. */
export function setAnalyticsConsent(
  granted: boolean,
  source: AnalyticsConsentSource = 'user_action',
): Promise<boolean> {
  generation += 1;
  const currentGeneration = generation;
  consentGranted = granted;

  if (!granted) {
    initialized = false;
    consentGrantedCaptured = false;
    pendingEvents = [];
    activation = null;
    return enqueueAdapterTransition(async () => {
      try {
        await adapter.optOutAnalyticsClient();
        return true;
      } catch {
        return false;
      }
    });
  }

  if (activation) return activation;
  if (initialized) return Promise.resolve(true);
  const config = readConfig();
  if (!config) return Promise.resolve(false);

  const attempt = enqueueAdapterTransition(async () => {
    if (!consentGranted || generation !== currentGeneration) return false;
    try {
      await adapter.initializeAnalyticsClient(config.key, config.host);
      if (!consentGranted || generation !== currentGeneration) {
        return false;
      }
      initialized = true;
      if (source === 'app_startup' && !appOpenedCaptured) {
        appOpenedCaptured = true;
        const appOpened = validateAnalyticsEvent('app_opened', {});
        if (appOpened) capture(appOpened);
      } else if (source === 'user_action' && !consentGrantedCaptured) {
        consentGrantedCaptured = true;
        const consentEvent = validateAnalyticsEvent('analytics_consent_granted', {});
        if (consentEvent) capture(consentEvent);
      }
      const queued = pendingEvents;
      pendingEvents = [];
      queued.forEach(capture);
      return true;
    } catch {
      if (generation === currentGeneration) {
        initialized = false;
        pendingEvents = [];
      }
      return false;
    }
  });
  activation = attempt;
  void attempt.finally(() => {
    if (activation === attempt) activation = null;
  });
  return attempt;
}

export function isAnalyticsConsentGranted(): boolean {
  return consentGranted;
}

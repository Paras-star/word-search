import posthog, { type CaptureResult } from 'posthog-js';
import type { AnalyticsProperties } from './analyticsAdapter';

let initialized = false;

const URL_PROPERTY_NAMES = new Set([
  '$current_url',
  '$pathname',
  '$host',
  '$referrer',
  '$referring_domain',
  '$url',
  '$initial_current_url',
  '$initial_url',
  '$initial_pathname',
  '$initial_host',
  '$initial_referrer',
  '$initial_referring_domain',
  'url',
  'current_url',
  'request_url',
  'url.full',
  'href',
]);

function removeUrlProperties(properties: CaptureResult['properties']): CaptureResult['properties'] {
  const filtered = { ...properties };
  for (const key of Object.keys(filtered)) {
    if (URL_PROPERTY_NAMES.has(key) || key.startsWith('$session_entry_')) {
      delete filtered[key];
    }
  }
  return filtered;
}

export function sanitizeAnalyticsEvent(event: CaptureResult): CaptureResult {
  return {
    ...event,
    properties: removeUrlProperties(event.properties),
    ...(event.$set ? { $set: removeUrlProperties(event.$set) } : {}),
    ...(event.$set_once ? { $set_once: removeUrlProperties(event.$set_once) } : {}),
  };
}

export function initializeAnalyticsClient(key: string, host: string): void {
  if (!initialized) {
    posthog.init(key, {
      api_host: host,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      capture_exceptions: false,
      opt_out_capturing_by_default: true,
      person_profiles: 'never',
      before_send: sanitizeAnalyticsEvent,
    });
    initialized = true;
  }
  posthog.opt_in_capturing();
}

export function captureAnalyticsEvent(event: string, properties: AnalyticsProperties): void {
  if (initialized) posthog.capture(event, properties);
}

export function optOutAnalyticsClient(): void {
  if (initialized) posthog.opt_out_capturing();
}

import posthog from 'posthog-js';
import type { AnalyticsProperties } from './analyticsAdapter';

let initialized = false;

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

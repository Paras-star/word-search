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

const DEVICE_METADATA_PROPERTY_NAMES = new Set([
  '$device_manufacturer',
  '$device_name',
  '$device_model',
  '$device_type',
  '$os_version',
  '$browser_version',
  '$timezone',
  '$locale',
  '$app_language',
  '$is_emulator',
  '$react_native_version',
  '$screen_height',
  '$screen_width',
  '$viewport_height',
  '$viewport_width',
]);

function sanitizeProperties<T extends Record<string, unknown>>(
  properties: T,
  preserveGeoipDisable = false,
): T {
  const filtered: Record<string, unknown> = { ...properties };
  for (const [key, value] of Object.entries(filtered)) {
    if (
      URL_PROPERTY_NAMES.has(key)
      || key.startsWith('$session_entry_')
      || DEVICE_METADATA_PROPERTY_NAMES.has(key)
      || key.startsWith('$geoip_') && !(preserveGeoipDisable && key === '$geoip_disable')
      || key.startsWith('geoip_')
    ) {
      delete filtered[key];
    } else if (
      (key === '$set' || key === '$set_once')
      && value !== null
      && typeof value === 'object'
      && !Array.isArray(value)
    ) {
      filtered[key] = sanitizeProperties(value as Record<string, unknown>);
    }
  }
  return filtered as T;
}

export function sanitizeAnalyticsEvent(event: CaptureResult): CaptureResult {
  return {
    ...event,
    properties: sanitizeProperties(event.properties, true),
    ...(event.$set ? { $set: sanitizeProperties(event.$set) } : {}),
    ...(event.$set_once ? { $set_once: sanitizeProperties(event.$set_once) } : {}),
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
      disableDeviceModel: true,
      before_send: sanitizeAnalyticsEvent,
    });
    initialized = true;
  }
  posthog.opt_in_capturing();
}

export function captureAnalyticsEvent(event: string, properties: AnalyticsProperties): void {
  if (initialized) posthog.capture(event, { ...properties, $geoip_disable: true });
}

export function optOutAnalyticsClient(): void {
  if (initialized) posthog.opt_out_capturing();
}

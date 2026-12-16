import PostHog, { type PostHogCustomAppProperties, type PostHogOptions } from 'posthog-react-native';
import type { AnalyticsProperties } from './analyticsAdapter';

let client: PostHog | null = null;

const DEVICE_METADATA_PROPERTY_NAMES = new Set([
  '$device_manufacturer',
  '$device_name',
  '$device_model',
  '$device_type',
  '$os_version',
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

type BeforeSendEvent<T> = T extends (event: infer Event) => unknown ? Event : never;
type NativeCaptureEvent = BeforeSendEvent<NonNullable<PostHogOptions['before_send']>>;

function sanitizeProperties<T extends Record<string, unknown>>(
  properties: T,
  preserveGeoipDisable = false,
): T {
  const sanitized: Record<string, unknown> = { ...properties };
  for (const [key, value] of Object.entries(sanitized)) {
    if (
      DEVICE_METADATA_PROPERTY_NAMES.has(key)
      || key.startsWith('$geoip_') && !(preserveGeoipDisable && key === '$geoip_disable')
      || key.startsWith('geoip_')
    ) {
      delete sanitized[key];
    } else if (
      (key === '$set' || key === '$set_once')
      && value !== null
      && typeof value === 'object'
      && !Array.isArray(value)
    ) {
      sanitized[key] = sanitizeProperties(value as Record<string, unknown>);
    }
  }
  return sanitized as T;
}

function sanitizeNativeAnalyticsEvent(event: NativeCaptureEvent): NativeCaptureEvent {
  const sanitized = { ...event };
  if (event.properties) {
    sanitized.properties = sanitizeProperties(event.properties, true);
  }
  if (event.$set) {
    sanitized.$set = sanitizeProperties(event.$set);
  }
  if (event.$set_once) {
    sanitized.$set_once = sanitizeProperties(event.$set_once);
  }
  return sanitized;
}

function minimizeNativeAppProperties(
  properties: PostHogCustomAppProperties,
): PostHogCustomAppProperties {
  return {
    ...(properties.$app_version ? { $app_version: properties.$app_version } : {}),
    ...(properties.$os_name ? { $os_name: properties.$os_name } : {}),
  };
}

export async function initializeAnalyticsClient(key: string, host: string): Promise<void> {
  if (!client) {
    client = new PostHog(key, {
      host,
      persistence: 'file',
      defaultOptIn: false,
      disableGeoip: true,
      customAppProperties: minimizeNativeAppProperties,
      before_send: sanitizeNativeAnalyticsEvent,
      captureAppLifecycleEvents: false,
      enableSessionReplay: false,
      capturePushNotificationSubscriptions: false,
      capturePushNotificationOpened: false,
      setDefaultPersonProperties: false,
      errorTracking: { autocapture: false, exceptionSteps: { enabled: false } },
      rageClickConfig: { enabled: false },
    });
  }
  await client.optIn();
}

export function captureAnalyticsEvent(event: string, properties: AnalyticsProperties): void {
  client?.capture(event, properties, { options: { process_person_profile: false } });
}

export async function optOutAnalyticsClient(): Promise<void> {
  if (client) await client.optOut();
}

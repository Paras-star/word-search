import PostHog from 'posthog-react-native';
import type { AnalyticsProperties } from './analyticsAdapter';

let client: PostHog | null = null;

export async function initializeAnalyticsClient(key: string, host: string): Promise<void> {
  if (!client) {
    client = new PostHog(key, {
      host,
      persistence: 'file',
      defaultOptIn: false,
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

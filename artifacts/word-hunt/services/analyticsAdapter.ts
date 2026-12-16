export type AnalyticsProperties = Record<string, string | number | boolean>;

export function initializeAnalyticsClient(_key: string, _host: string): void | Promise<void> {}
export function captureAnalyticsEvent(_event: string, _properties: AnalyticsProperties): void {}
export function optOutAnalyticsClient(): void | Promise<void> {}

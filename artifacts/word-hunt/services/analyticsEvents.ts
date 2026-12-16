export type GameMode = 'classic' | 'time';
export type PuzzleType = 'standard' | 'onboarding' | 'daily';
export type AdPlacement =
  | 'home-coins'
  | 'puzzle-hints'
  | 'results-coins'
  | 'endless-hints'
  | 'endless-shuffle';
export type AdFailureReason =
  | 'unavailable'
  | 'closed'
  | 'error'
  | 'save_failed'
  | 'timeout'
  | 'cancelled';
export type RewardSource = 'puzzle_completion' | 'treasure_chest';

export type AnalyticsEventProperties = {
  app_opened: Record<never, never>;
  analytics_consent_granted: Record<never, never>;
  onboarding_completed: Record<never, never>;
  mode_selected: { mode: GameMode };
  puzzle_started: { mode: GameMode; puzzle_type: PuzzleType };
  puzzle_completed: {
    mode: GameMode;
    puzzle_type: PuzzleType;
    duration_seconds: number;
  };
  puzzle_abandoned: {
    mode: GameMode;
    puzzle_type: PuzzleType;
    elapsed_seconds: number;
  };
  daily_puzzle_started: Record<never, never>;
  daily_puzzle_completed: { duration_seconds: number };
  endless_session_started: Record<never, never>;
  endless_session_ended: { duration_seconds: number };
  hint_used: { game_mode: GameMode | 'endless' };
  shuffle_used: Record<never, never>;
  rewarded_ad_requested: { placement: AdPlacement };
  rewarded_ad_impression: { placement: AdPlacement };
  rewarded_ad_earned: { placement: AdPlacement };
  rewarded_ad_failed: { placement: AdPlacement; reason: AdFailureReason };
  coins_earned: { amount: number; source: 'onboarding' | 'daily_puzzle' | 'puzzle_completion' | 'rewarded_ad' };
  coins_spent: { amount: number; source: 'treasure_chest' };
  dumpling_awarded: { source: RewardSource };
  dumpling_collected: { source: RewardSource; duplicate: boolean };
};

export type AnalyticsEventName = keyof AnalyticsEventProperties;
export type AnalyticsEventPayload = {
  [Event in AnalyticsEventName]: {
    event: Event;
    properties: AnalyticsEventProperties[Event];
  };
}[AnalyticsEventName];

type Rule = (value: unknown) => boolean;
const oneOf = (...values: string[]): Rule => value => typeof value === 'string' && values.includes(value);
const integer = (minimum: number, maximum: number): Rule => value =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const booleanValue: Rule = value => typeof value === 'boolean';

const eventRules: Record<AnalyticsEventName, Record<string, Rule>> = {
  app_opened: {},
  analytics_consent_granted: {},
  onboarding_completed: {},
  mode_selected: { mode: oneOf('classic', 'time') },
  puzzle_started: { mode: oneOf('classic', 'time'), puzzle_type: oneOf('standard', 'onboarding', 'daily') },
  puzzle_completed: {
    mode: oneOf('classic', 'time'),
    puzzle_type: oneOf('standard', 'onboarding', 'daily'),
    duration_seconds: integer(0, 86_400),
  },
  puzzle_abandoned: {
    mode: oneOf('classic', 'time'),
    puzzle_type: oneOf('standard', 'onboarding', 'daily'),
    elapsed_seconds: integer(0, 86_400),
  },
  daily_puzzle_started: {},
  daily_puzzle_completed: { duration_seconds: integer(0, 86_400) },
  endless_session_started: {},
  endless_session_ended: { duration_seconds: integer(0, 86_400) },
  hint_used: { game_mode: oneOf('classic', 'time', 'endless') },
  shuffle_used: {},
  rewarded_ad_requested: { placement: oneOf('home-coins', 'puzzle-hints', 'results-coins', 'endless-hints', 'endless-shuffle') },
  rewarded_ad_impression: { placement: oneOf('home-coins', 'puzzle-hints', 'results-coins', 'endless-hints', 'endless-shuffle') },
  rewarded_ad_earned: { placement: oneOf('home-coins', 'puzzle-hints', 'results-coins', 'endless-hints', 'endless-shuffle') },
  rewarded_ad_failed: {
    placement: oneOf('home-coins', 'puzzle-hints', 'results-coins', 'endless-hints', 'endless-shuffle'),
    reason: oneOf('unavailable', 'closed', 'error', 'save_failed', 'timeout', 'cancelled'),
  },
  coins_earned: {
    amount: integer(1, 100_000),
    source: oneOf('onboarding', 'daily_puzzle', 'puzzle_completion', 'rewarded_ad'),
  },
  coins_spent: { amount: integer(1, 100_000), source: oneOf('treasure_chest') },
  dumpling_awarded: { source: oneOf('puzzle_completion', 'treasure_chest') },
  dumpling_collected: {
    source: oneOf('puzzle_completion', 'treasure_chest'),
    duplicate: booleanValue,
  },
};

export function validateAnalyticsEvent(event: string, properties: unknown): AnalyticsEventPayload | null {
  if (!Object.prototype.hasOwnProperty.call(eventRules, event)
    || properties === null
    || typeof properties !== 'object'
    || Array.isArray(properties)) return null;

  const prototype = Object.getPrototypeOf(properties);
  if (prototype !== Object.prototype && prototype !== null) return null;

  const rules = eventRules[event as AnalyticsEventName];
  const keys = Object.keys(properties);
  if (keys.length !== Object.keys(rules).length || keys.some(key => !Object.prototype.hasOwnProperty.call(rules, key))) {
    return null;
  }

  const record = properties as Record<string, unknown>;
  if (keys.some(key => !rules[key](record[key]))) return null;

  return { event: event as AnalyticsEventName, properties: { ...record } } as AnalyticsEventPayload;
}

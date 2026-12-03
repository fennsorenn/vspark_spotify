import type { ActionSettings, ActionsSdk, Out, TemplateBuilder } from '@vspark/plugin-sdk';

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const strOf = (v: unknown) => (typeof v === 'string' ? v : '');
export const numOf = (v: unknown, d: number, min = 0) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : d;

export type Source = 'chat_command' | 'redemption' | 'trigger';
export const SOURCES: readonly Source[] = ['chat_command', 'redemption', 'trigger'];

/**
 * The trigger part shared by the Spotify Action kinds: the source node, its
 * match gate and the rank gate (chat only). Returns the gate output and the
 * ports the rest of the graph reads (query text, user, user key, payload).
 */
export function addSource(
  a: ActionsSdk,
  b: TemplateBuilder,
  source: Source
): { pass: Out; query?: Out; user?: Out; userKey?: Out; payload?: Out } {
  if (source === 'chat_command') {
    b.node('trigger', a.sources.chatCommand, 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('match', 'regex', 280, 420, { flags: 'i' });
    b.wire('trigger', 'command', 'match', 'text');
    b.setting('derived.commandPattern', 'match', 'pattern', 0, 500);
    b.node('gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'gate', 'in');
    b.wire('match', 'matched', 'gate', 'condition');
    const pass = a.addRankGate(b, 'trigger', ['gate', 'then'], 840);
    return { pass, query: ['trigger', 'args'], user: ['trigger', 'displayName'], userKey: ['trigger', 'username'] };
  }
  if (source === 'redemption') {
    b.node('trigger', a.sources.redemption, 0, 200);
    b.setting('account', 'trigger', 'account', -280, 200);
    b.node('match', 'regex', 280, 420, { flags: 'i' });
    b.wire('trigger', 'rewardTitle', 'match', 'text');
    b.setting('derived.rewardPattern', 'match', 'pattern', 0, 500);
    b.node('gate', 'if_else', 560, 200);
    b.wire('trigger', 'event', 'gate', 'in');
    b.wire('match', 'matched', 'gate', 'condition');
    return { pass: ['gate', 'then'], query: ['trigger', 'message'], user: ['trigger', 'displayName'], userKey: ['trigger', 'username'] };
  }
  b.node('trigger', a.sources.namedTrigger, 0, 200);
  b.setting('trigger', 'trigger', 'name', -280, 200);
  return { pass: ['trigger', 'event'], payload: ['trigger', 'payload'] };
}

/** Global cooldown (`cooldown.*`) then per-user cooldown (`userCooldown.seconds`,
 *  group rendered from `derived.userCooldownGroup` — the Keyword combo's
 *  `comboKey` trick, so the stock `cooldown` node needs no per-key input). */
export function addCooldowns(
  a: ActionsSdk,
  b: TemplateBuilder,
  entry: Out,
  src: { userKey?: Out; payload?: Out },
  x: number
): Out {
  const global = a.addCooldown(b, [entry], x);
  b.node('user_cd_key', 'text_format', x + 280, 640, { fields: ['user'] });
  b.setting('derived.userCooldownGroup', 'user_cd_key', 'template', x, 760);
  if (src.userKey) b.wire(src.userKey[0], src.userKey[1], 'user_cd_key', 'user');
  if (src.payload) b.wire(src.payload[0], src.payload[1], 'user_cd_key', 'values');
  b.node('user_cd', 'cooldown', x + 560, 200);
  b.wire(global[0], global[1], 'user_cd', 'in');
  b.setting('userCooldown.seconds', 'user_cd', 'seconds', x + 280, 840);
  b.wire('user_cd_key', 'text', 'user_cd', 'group');
  return ['user_cd', 'out'];
}

/** `if_else(replyEnabled)` → `overlive_send_chat(template ← text)`. */
export function addReply(a: ActionsSdk, b: TemplateBuilder, fire: Out, text: Out, x: number): void {
  b.node('reply_gate', 'if_else', x, 200);
  b.wire(fire[0], fire[1], 'reply_gate', 'in');
  b.setting('replyEnabled', 'reply_gate', 'condition', x - 280, 360);
  b.node('send', a.sources.sendChat, x + 280, 200);
  b.wire('reply_gate', 'then', 'send', 'fire');
  b.wire(text[0], text[1], 'send', 'template');
  b.setting('account', 'send', 'account', x, 420);
}

/** Settings every Spotify Action kind shares, normalized. */
export function normalizeTrigger(a: ActionsSdk, src: Record<string, unknown>, source: Source, defaultCommand: string) {
  const command = strOf(src.command ?? defaultCommand).trim();
  const aliases = strOf(src.aliases);
  const userCooldown = isObj(src.userCooldown) ? src.userCooldown : {};
  return {
    source,
    account: strOf(src.account),
    command,
    aliases,
    reward: strOf(src.reward),
    trigger: strOf(src.trigger),
    minRank: a.normalizeRank(src.minRank),
    cooldown: a.normalizeCooldown(src.cooldown, 0),
    userCooldown: { seconds: numOf(userCooldown.seconds, 0) },
    replyEnabled: src.replyEnabled !== false,
    derived: {
      commandPattern: a.commandPattern(a.commandNames(command, aliases)),
      rewardPattern: a.rewardPattern(src.reward),
      userCooldownGroup: source === 'trigger' ? 'spotify:${displayName}${username}' : 'spotify:${user}',
    },
  } satisfies ActionSettings;
}

import type { ActionsSdk, InputOut, Out, TemplateBuilder } from '@vspark/plugin-sdk';

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const strOf = (v: unknown) => (typeof v === 'string' ? v : '');
export const numOf = (v: unknown, d: number, min = 0) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : d;

/** The display-name output of a resolved input (a `user` input from the
 *  trigger carries name + display; a fixed value is a plain output). */
export function displayOf(input: InputOut | undefined): Out | undefined {
  if (!input) return undefined;
  return Array.isArray(input) ? (input as Out) : input.display;
}

/** Wire a resolved input into `to.toPort` when there is one. */
export function wireInput(b: TemplateBuilder, input: Out | undefined, to: string, toPort: string): void {
  if (input) b.wire(input[0], input[1], to, toPort);
}

/** `if_else(replyEnabled)` → `overlive_send_chat(template ← text)`; the
 *  step's `account` picks who sends it. Any of `fire` sends. */
export function addReply(a: ActionsSdk, b: TemplateBuilder, fire: Out[], text: Out, x: number): void {
  b.node('reply_gate', 'if_else', x, 0);
  for (const f of fire) b.wire(f[0], f[1], 'reply_gate', 'in');
  b.setting('replyEnabled', 'reply_gate', 'condition', x - 280, 160);
  b.node('send', a.sources.sendChat, x + 280, 0);
  b.wire('reply_gate', 'then', 'send', 'fire');
  b.wire(text[0], text[1], 'send', 'template');
  b.setting('account', 'send', 'account', x, 220);
}

/** Reply settings every Spotify step with a chat reply shares. */
export function normalizeReply(src: Record<string, unknown>) {
  return { account: strOf(src.account), replyEnabled: src.replyEnabled !== false };
}

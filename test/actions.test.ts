import type { ActionSettings, StepContext, StepTypeDef, TriggerData } from '@vspark/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { COMMANDS, OPERATIONS, commandStep } from '../src/shared/actions/commands.js';
import { LEGACY_CONVERTERS } from '../src/shared/actions/legacy.js';
import { PRESETS } from '../src/shared/actions/presets.js';
import { SONG_REQUEST, songRequestStep } from '../src/shared/actions/songRequest.js';
import shared from '../src/shared/index.js';
import { PartRecorder, fakeActions } from './fakeSdk.js';

function get(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** What a chat command trigger hands the steps (vspark's chat_command). */
const CHAT: TriggerData = {
  user: { name: ['@trigger', 'username'], display: ['@trigger', 'displayName'] },
  text: ['@trigger', 'args'],
  groups: ['@trigger', 'groups'],
};

/** Build a step the way vspark's assembler does: inputs bound to the trigger
 *  data by their default source, a fixed value otherwise. Every edge must
 *  start at a node of the part or at a handed-in (`@`) output, and every
 *  settings node must read a field the normalized settings have. */
function buildStep(step: StepTypeDef, settings: ActionSettings, data: TriggerData = CHAT) {
  const b = new PartRecorder();
  const inputs: StepContext['inputs'] = {};
  for (const input of step.inputs ?? []) {
    const from = input.from;
    if (from === 'user' && data.user) inputs[input.name] = input.type === 'user' ? data.user : data.user.display;
    else if (from && from !== 'user' && from !== 'rank' && data[from]) inputs[input.name] = data[from];
    else inputs[input.name] = b.value(`inputs.${input.name}.value`, 0, 0);
  }
  step.build(b, settings, { fire: [['@counter', 'done'], ['@counter_gate', 'else']], data, inputs, counter: ['@count', 'value'] });
  const ids = new Set(b.nodes.map((n) => n.id));
  for (const e of b.edges) {
    if (!e.fromNodeId.startsWith('@')) expect(ids, `edge from ${e.fromNodeId}`).toContain(e.fromNodeId);
    expect(ids, `edge to ${e.toNodeId}`).toContain(e.toNodeId);
  }
  for (const n of b.nodes.filter((n) => n.kind === 'settings')) {
    const field = n.defaultConfig!.field as string;
    if (field.startsWith('inputs.')) continue;
    expect(get(settings, field), `setting ${field}`).not.toBeUndefined();
  }
  return b;
}

describe('song request step', () => {
  const step = songRequestStep(fakeActions);

  it('builds a valid part; the song comes from the trigger text', () => {
    const b = buildStep(step, step.defaults());
    const into = (port: string) => b.edges.find((e) => e.toNodeId === 'request' && e.toPort === port);
    expect(into('fire')).toBeDefined();
    expect(into('query')?.fromPort).toBe('args');
    expect(into('user')?.fromPort).toBe('displayName');
    // Both fire signals reach the request; the reply follows `replied`.
    expect(b.edges.filter((e) => e.toNodeId === 'request' && e.toPort === 'fire')).toHaveLength(2);
    expect(b.edges.some((e) => e.fromNodeId === 'request' && e.fromPort === 'replied' && e.toNodeId === 'reply_gate')).toBe(true);
  });

  it('a named trigger feeds the payload (song and user inside)', () => {
    const b = buildStep(step, step.defaults(), { text: ['@trigger', 'payload'], payload: ['@trigger', 'payload'] });
    expect(b.edges.find((e) => e.toNodeId === 'request' && e.toPort === 'payload')?.fromPort).toBe('payload');
  });

  it('normalizes defaults (replies, rules) and needs a song', () => {
    const s = step.defaults();
    expect(s).toMatchObject({ replyEnabled: true, account: '' });
    expect(get(s, 'replies.rejected.user_limit')).toContain('${user}');
    expect(step.inputs!.find((i) => i.name === 'query')).toMatchObject({ required: true, from: 'text' });
    expect(step.defaultTrigger).toBe('chat_command');
  });
});

describe('queue command steps (one per command)', () => {
  for (const op of OPERATIONS) {
    it(`builds a valid part for ${op}`, () => {
      const step = commandStep(fakeActions, op);
      expect(step.type).toBe(COMMANDS[op].type);
      buildStep(step, step.normalize({}));
      // Without anything from the trigger (a hotkey), fixed values stand in.
      buildStep(step, step.normalize({}), {});
    });
  }

  it('wrong song needs the viewer; remove takes the position from the text', () => {
    expect(commandStep(fakeActions, 'wrong_song').inputs).toEqual([expect.objectContaining({ name: 'user', type: 'user', required: true })]);
    const remove = commandStep(fakeActions, 'remove');
    const b = buildStep(remove, remove.normalize({}));
    expect(b.edges.find((e) => e.toNodeId === 'remove' && e.toPort === 'position')?.fromPort).toBe('args');
    expect(commandStep(fakeActions, 'skip').inputs).toEqual([]);
  });

  it('only shows the fields a command uses', () => {
    const paths = (op: (typeof OPERATIONS)[number]) => commandStep(fakeActions, op).form!.map((f) => f.path);
    expect(paths('queue')).toContain('queueLimit');
    expect(paths('skip')).not.toContain('queueLimit');
    expect(paths('wrong_song')).toContain('replyFail');
    expect(paths('current_song')).not.toContain('replyFail');
  });
});

describe('presets', () => {
  it('cover the chat commands with their default rank and no global cooldown', () => {
    const byCommand = Object.fromEntries(PRESETS.filter((p) => p.trigger?.type === 'chat_command').map((p) => [p.trigger!.command, p]));
    expect(Object.keys(byCommand).sort()).toEqual(['queue', 'skip', 'song', 'sr', 'srremove', 'wrongsong']);
    expect(byCommand.srremove!.options).toMatchObject({ minRank: 'mod' });
    expect(byCommand.skip!.options).toMatchObject({ minRank: 'mod' });
    for (const p of PRESETS) expect(p.options).toMatchObject({ cooldown: { seconds: 0 } });
    expect(PRESETS.find((p) => p.trigger?.type === 'redemption')?.steps).toEqual([{ type: SONG_REQUEST }]);
  });
});

describe('legacy converters (API 1 kinds)', () => {
  it('drops the former all-in-one chat command', () => {
    expect(LEGACY_CONVERTERS.spotify_chat_command!({})).toBeNull();
  });

  it('a song request becomes its trigger by source + the step', () => {
    const common = { account: 'acc', replyEnabled: false, rules: { maxPerUser: 2 }, replies: { queued: 'q' }, minRank: 'sub', cooldown: { seconds: 5, group: 'g' }, userCooldown: { seconds: 30 } };
    expect(LEGACY_CONVERTERS[SONG_REQUEST]!({ ...common, source: 'chat_command', command: 'request', aliases: 'sr' })).toEqual({
      trigger: { type: 'chat_command', account: 'acc', command: 'request', aliases: 'sr' },
      steps: [{ type: SONG_REQUEST, account: 'acc', replyEnabled: false, rules: { maxPerUser: 2 }, replies: { queued: 'q' } }],
      options: { minRank: 'sub', cooldown: { seconds: 5, group: 'g' }, userCooldown: { seconds: 30 } },
    });
    const red = LEGACY_CONVERTERS[SONG_REQUEST]!({ ...common, source: 'redemption', reward: 'Song' })!;
    expect(red.trigger).toEqual({ type: 'redemption', account: 'acc', reward: 'Song' });
    expect(red.options).not.toHaveProperty('minRank');
    expect(LEGACY_CONVERTERS[SONG_REQUEST]!({ source: 'trigger', trigger: 'sr' })!.trigger).toEqual({ type: 'named_trigger', name: 'sr' });
  });

  it('each command kind becomes a chat command + its step', () => {
    for (const op of OPERATIONS) {
      const c = COMMANDS[op];
      const out = LEGACY_CONVERTERS[c.type]!({ account: 'a', command: '', reply: 'r', minRank: 'mod' })!;
      expect(out.trigger).toMatchObject({ type: 'chat_command', command: c.command });
      expect(out.steps).toEqual([expect.objectContaining({ type: c.type, reply: 'r', account: 'a' })]);
      expect(out.options).toMatchObject({ minRank: 'mod' });
    }
  });
});

describe('shared module', () => {
  const out = shared({ apiVersion: 2, actions: fakeActions });
  it('prefixes every contribution with the plugin id', () => {
    for (const s of out.stepTypes ?? []) expect(s.type).toMatch(/^spotify_/);
    for (const p of out.actionPresets ?? []) expect(p.id).toMatch(/^spotify_/);
    for (const k of Object.keys(out.legacyConverters ?? {})) expect(k).toMatch(/^spotify_/);
    for (const c of out.compositeTypes ?? []) expect(c.type).toMatch(/^spotify_/);
  });
  it('presets only use its own steps or built-in triggers', () => {
    const steps = new Set((out.stepTypes ?? []).map((s) => s.type));
    for (const p of out.actionPresets ?? []) for (const s of p.steps) expect(steps).toContain(s.type);
  });
  it('every playback step builds', () => {
    for (const s of out.stepTypes ?? []) buildStep(s, s.normalize({}));
  });
  it('has a preset for every composite type', () => {
    const presetTypes = new Set((out.compositePresets ?? []).map((p) => p.type));
    for (const c of out.compositeTypes ?? []) expect(presetTypes).toContain(c.type);
  });
});

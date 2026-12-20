import type { ActionSettings, Out, SharedSdk, StepContext, StepTypeDef } from '@vspark/plugin-sdk';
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

/** The field outputs a chat command trigger hands the steps (vspark's chat_command). */
const CHAT: Record<string, Out> = {
  user: ['@trigger', 'displayName'],
  username: ['@trigger', 'username'],
  message: ['@trigger', 'args'],
  args: ['@trigger', 'args'],
  groups: ['@args_match', 'groups'],
};

/** Build a step the way vspark's assembler does: each input rendered by a
 *  formatter of the host (handed in as an `@` output). Every edge must start
 *  at a node of the part or at a handed-in (`@`) output, and every settings
 *  node must read a field the normalized settings have. */
function buildStep(step: StepTypeDef, settings: ActionSettings, fields: Record<string, Out> = CHAT) {
  const b = new PartRecorder();
  const inputs: StepContext['inputs'] = {};
  for (const input of step.inputs ?? []) inputs[input.name] = [`@fmt_${input.name}`, input.type === 'number' ? 'value' : 'text'];
  step.build(b, settings, {
    fire: [['@counter', 'done'], ['@counter_gate', 'else']],
    inputs,
    fields,
    counter: ['@count', 'value'],
    format: (field, as) => [`@fmt_${field}`, as === 'number' ? 'value' : as === 'record' ? 'record' : 'text'],
  });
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

  it('builds a valid part; the song and requester are its inputs', () => {
    const b = buildStep(step, step.defaults());
    const into = (port: string) => b.edges.find((e) => e.toNodeId === 'request' && e.toPort === port);
    expect(into('fire')).toBeDefined();
    expect(into('query')?.fromNodeId).toBe('@fmt_query');
    expect(into('user')?.fromNodeId).toBe('@fmt_user');
    expect(into('payload')).toBeUndefined(); // a chat command has no payload
    // Both fire signals reach the request; the reply follows `replied`.
    expect(b.edges.filter((e) => e.toNodeId === 'request' && e.toPort === 'fire')).toHaveLength(2);
    expect(b.edges.some((e) => e.fromNodeId === 'request' && e.fromPort === 'replied' && e.toNodeId === 'reply_gate')).toBe(true);
  });

  it('a trigger with data also feeds the payload (the fallback song / requester)', () => {
    const b = buildStep(step, step.defaults(), { payload: ['@trigger', 'payload'] });
    expect(b.edges.find((e) => e.toNodeId === 'request' && e.toPort === 'payload')?.fromPort).toBe('payload');
  });

  it('normalizes defaults (replies, rules) and needs a song', () => {
    const s = step.defaults();
    expect(s).toMatchObject({ replyEnabled: true, account: '' });
    expect(get(s, 'replies.rejected.user_limit')).toContain('${user}');
    expect(step.inputs).toEqual([
      expect.objectContaining({ name: 'query', type: 'text', required: true, default: '${message}' }),
      expect.objectContaining({ name: 'user', type: 'text', default: '${user}' }),
    ]);
    expect(step.defaultTrigger).toBe('chat_command');
  });
});

describe('queue command steps (one per command)', () => {
  for (const op of OPERATIONS) {
    it(`builds a valid part for ${op}`, () => {
      const step = commandStep(fakeActions, op);
      expect(step.type).toBe(COMMANDS[op].type);
      buildStep(step, step.normalize({}));
      // A trigger with no fields (a hotkey) builds the same part.
      buildStep(step, step.normalize({}), {});
    });
  }

  it('wrong song needs the viewer; remove takes the position as a number from the text', () => {
    expect(commandStep(fakeActions, 'wrong_song').inputs).toEqual([
      expect.objectContaining({ name: 'user', type: 'text', required: true, default: '${user}' }),
    ]);
    const remove = commandStep(fakeActions, 'remove');
    expect(remove.inputs![0]).toMatchObject({ name: 'position', type: 'number', default: '${message}' });
    const b = buildStep(remove, remove.normalize({}));
    expect(b.edges.find((e) => e.toNodeId === 'remove' && e.toPort === 'position')).toMatchObject({ fromNodeId: '@fmt_position', fromPort: 'value' });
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
    const named = LEGACY_CONVERTERS[SONG_REQUEST]!({ source: 'trigger', trigger: 'sr' })!;
    expect(named.trigger).toEqual({ type: 'named_trigger', name: 'sr' });
    expect((named.steps as ActionSettings[])[0]).toMatchObject({ inputs: { query: '${payload.message}', user: '${payload.displayName}' } });
    const chat = LEGACY_CONVERTERS[SONG_REQUEST]!({ ...common, source: 'chat_command' })!;
    expect((chat.steps as ActionSettings[])[0]).not.toHaveProperty('inputs');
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
  const out = shared({ apiVersion: 2, actions: fakeActions, composites: {} as SharedSdk['composites'] });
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

describe('reply placeholders', () => {
  const used = (t: unknown) => [...String(t ?? '').matchAll(/\$\{(\w+(?:\.\w+)*)\}/g)].map((m) => m[1]);
  it('every default text uses only the placeholders its field declares', () => {
    for (const step of shared({ apiVersion: 2, actions: fakeActions, composites: {} as SharedSdk['composites'] }).stepTypes ?? []) {
      const s = step.defaults();
      for (const f of step.form ?? []) {
        if (!f.placeholders) continue;
        for (const p of used(get(s, f.path))) expect(f.placeholders, `${step.type} ${f.path}: \${${p}}`).toContain(p);
      }
    }
  });
});

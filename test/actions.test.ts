import type { ActionKindDef, ActionSettings } from '@vspark/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { COMMAND_KINDS, commandKind, OPERATIONS } from '../src/shared/actions/commands.js';
import { songRequestKind } from '../src/shared/actions/songRequest.js';
import shared from '../src/shared/index.js';
import { fakeActions } from './fakeSdk.js';

function get(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Every template must be a well-formed graph whose settings nodes read
 *  fields the normalized settings actually have. */
function checkTemplate(kind: ActionKindDef, settings: ActionSettings) {
  const shapeOnly = Object.fromEntries(kind.fields.filter((f) => f.class === 'shape').map((f) => [f.path, settings[f.path]]));
  const g = kind.build(shapeOnly);
  const ids = g.nodes.map((n) => n.id);
  expect(new Set(ids).size, 'unique node ids').toBe(ids.length);
  for (const e of g.edges) {
    expect(ids, `edge from ${e.fromNodeId}`).toContain(e.fromNodeId);
    expect(ids, `edge to ${e.toNodeId}`).toContain(e.toNodeId);
  }
  for (const n of g.nodes.filter((n) => n.kind === 'settings')) {
    const field = n.defaultConfig!.field as string;
    expect(get(settings, field), `setting ${field}`).not.toBeUndefined();
  }
  return g;
}

describe('song request kind', () => {
  const kind = songRequestKind(fakeActions);
  for (const source of ['chat_command', 'redemption', 'trigger']) {
    it(`builds a valid graph for source ${source}`, () => {
      const s = kind.normalize({ source, command: '!sr', reward: 'Song request', trigger: 'sr' });
      const g = checkTemplate(kind, s);
      expect(g.nodes.some((n) => n.kind === 'spotify_request_add')).toBe(true);
      expect(g.nodes.filter((n) => n.kind === 'cooldown')).toHaveLength(2); // global + per user
    });
  }
  it('normalizes defaults (command, replies, rules, derived patterns)', () => {
    const s = kind.defaults();
    expect(s).toMatchObject({ source: 'chat_command', command: 'sr', replyEnabled: true });
    expect(get(s, 'derived.commandPattern')).toBe('^(?:sr)$');
    expect(get(s, 'replies.rejected.user_limit')).toContain('${user}');
    expect(get(s, 'derived.userCooldownGroup')).toBe('spotify:${user}');
  });
  it('only rank-gates chat commands', () => {
    const chat = kind.build({ source: 'chat_command' });
    const redemption = kind.build({ source: 'redemption' });
    expect(chat.nodes.some((n) => n.kind === 'chat_rank')).toBe(true);
    expect(redemption.nodes.some((n) => n.kind === 'chat_rank')).toBe(false);
  });
});

describe('spotify chat command kinds (one per command)', () => {
  for (const operation of OPERATIONS) {
    it(`builds a valid graph for ${operation}`, () => {
      const kind = commandKind(fakeActions, operation);
      expect(kind.kind).toBe(COMMAND_KINDS[operation].kind);
      checkTemplate(kind, kind.normalize({}));
    });
  }
  it('defaults mod-only for remove and skip', () => {
    expect(commandKind(fakeActions, 'skip').normalize({}).minRank).toBe('mod');
    expect(commandKind(fakeActions, 'remove').normalize({}).minRank).toBe('mod');
    expect(commandKind(fakeActions, 'wrong_song').normalize({})).toMatchObject({ minRank: 'everyone', command: 'wrongsong' });
  });
  it('only shows the fields a command uses', () => {
    const paths = (op: (typeof OPERATIONS)[number]) => commandKind(fakeActions, op).form!.map((f) => f.path);
    expect(paths('queue')).toContain('queueLimit');
    expect(paths('skip')).not.toContain('queueLimit');
    expect(paths('wrong_song')).toContain('replyFail');
    expect(paths('current_song')).not.toContain('replyFail');
    expect(paths('current_song')).not.toContain('operation');
  });
});

describe('shared module', () => {
  const out = shared({ apiVersion: 1, actions: fakeActions });
  it('prefixes every contribution with the plugin id', () => {
    for (const k of out.actionKinds ?? []) expect(k.kind).toMatch(/^spotify_/);
    for (const c of out.compositeTypes ?? []) expect(c.type).toMatch(/^spotify_/);
    for (const id of Object.keys(out.responseTypes ?? {})) expect(id).toMatch(/^spotify_/);
  });
  it('has a preset for every composite type', () => {
    const presetTypes = new Set((out.compositePresets ?? []).map((p) => p.type));
    for (const c of out.compositeTypes ?? []) expect(presetTypes).toContain(c.type);
  });
});

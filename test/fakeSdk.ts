// Test doubles for the injected SDK, modelled on vspark's shared/actions.ts
// (Tpl, addRankGate, addCooldown) as of 2026-11-26.
import type { ActionsSdk, BackendContext, GraphEdgeDescriptor, GraphNodeDescriptor, TemplateBuilder } from '@vspark/plugin-sdk';

class Tpl implements TemplateBuilder {
  nodes: GraphNodeDescriptor[] = [];
  edges: GraphEdgeDescriptor[] = [];
  private cfg = new Map<string, string>();
  node(id: string, kind: string, x: number, y: number, defaultConfig?: Record<string, unknown>) {
    this.nodes.push(defaultConfig ? { id, kind, position: { x, y }, defaultConfig } : { id, kind, position: { x, y } });
    return id;
  }
  wire(fromNodeId: string, fromPort: string, toNodeId: string, toPort: string) {
    this.edges.push({ fromNodeId, fromPort, toNodeId, toPort });
  }
  setting(field: string, to: string, toPort: string, x: number, y: number) {
    let id = this.cfg.get(field);
    if (!id) {
      id = `cfg_${field.replace(/\./g, '_')}`;
      this.cfg.set(field, id);
      this.nodes.push({ id, kind: 'settings', position: { x, y }, defaultConfig: { field } });
    }
    this.edges.push({ fromNodeId: id, fromPort: 'value', toNodeId: to, toPort });
  }
  out() {
    return { nodes: this.nodes, edges: this.edges };
  }
}

export const fakeActions: ActionsSdk = {
  Tpl,
  addRankGate(b, source, entry, x) {
    b.node('rank', 'chat_rank', x, 420);
    for (const p of ['isSub', 'isMod', 'isBroadcaster']) b.wire(source, p, 'rank', p);
    b.setting('minRank', 'rank', 'minRank', x - 280, 560);
    b.node('rank_gate', 'if_else', x + 280, 200);
    b.wire(entry[0], entry[1], 'rank_gate', 'in');
    b.wire('rank', 'passes', 'rank_gate', 'condition');
    return ['rank_gate', 'then'];
  },
  addCooldown(b, entries, x) {
    b.node('cooldown', 'cooldown', x, 200);
    for (const [n, p] of entries) b.wire(n, p, 'cooldown', 'in');
    b.setting('cooldown.seconds', 'cooldown', 'seconds', x - 280, 640);
    b.setting('cooldown.group', 'cooldown', 'group', x - 280, 720);
    return ['cooldown', 'out'];
  },
  commandNames(command, aliases) {
    const all = `${command ?? ''} ${aliases ?? ''}`.split(/[\s,]+/).map((s) => s.replace(/^!/, '').toLowerCase()).filter(Boolean);
    return [...new Set(all)];
  },
  commandPattern: (names) => (names.length ? `^(?:${names.join('|')})$` : ''),
  escapeRegExp: (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  rewardPattern: (r) => (typeof r === 'string' && r.trim() ? `^\\s*${r.trim()}\\s*$` : ''),
  normalizeRank: (raw) => (['everyone', 'sub', 'mod', 'broadcaster'].includes(raw as string) ? (raw as 'mod') : 'everyone'),
  normalizeCooldown: (raw, d) => {
    const r = (raw ?? {}) as { seconds?: unknown; group?: unknown };
    return { seconds: typeof r.seconds === 'number' ? r.seconds : d, group: typeof r.group === 'string' ? r.group : '' };
  },
  sources: { chatCommand: 'overlive_chat_command', redemption: 'overlive_redemption', namedTrigger: 'on_trigger', sendChat: 'overlive_send_chat' },
};

/** Minimal backend context: in-memory storage, recorded publishes and events. */
export function fakeContext() {
  const store = new Map<string, unknown>();
  const published: Record<string, unknown>[] = [];
  const routed: { kind: string; payload: unknown }[] = [];
  const kv = (prefix: string) => ({
    get: <T>(k: string) => store.get(prefix + k) as T | undefined,
    set: (k: string, v: unknown) => void store.set(prefix + k, v),
    delete: (k: string) => void store.delete(prefix + k),
  });
  const ctx = {
    pluginId: 'spotify',
    version: '0.0.0',
    storage: { ...kv(''), project: (pid: string) => kv(`${pid}/`) },
    data: { publish: (_p: string, f: Record<string, unknown>) => void published.push(f), isReferenced: () => true },
    logic: { routeEvent: (_p: string, kind: string, _port: string, payload: unknown) => void routed.push({ kind, payload }), hasConsumers: () => true, resolveAccount: () => undefined },
    accounts: {
      defaultFor: () => ({ id: 'acc1', projectId: 'p1', provider: 'spotify:spotify', label: 'me', identity: {}, status: 'connected' }),
      withToken: <T>(_id: string, fn: (t: string) => Promise<T>) => fn('token'),
      invalidate: () => {},
    },
    log: { info() {}, warn() {}, error() {} },
    config: {},
  } as unknown as BackendContext;
  return { ctx, store, published, routed };
}

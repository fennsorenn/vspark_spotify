// Test doubles for the injected SDK, modelled on vspark's shared
// actionModel.ts (PartBuilder, sinkStep) as of 2026-12-05 (plugin API 2,
// step inputs as templates).
import type { ActionsSdk, BackendContext, GraphEdgeDescriptor, GraphNodeDescriptor, Out, TemplateBuilder } from '@vspark/plugin-sdk';

/** Records one part's nodes and edges. Settings nodes are `cfg_<field>`;
 *  `@`-prefixed ids are outputs handed in from elsewhere (left as they are). */
export class PartRecorder implements TemplateBuilder {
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
  private cfgNode(field: string, x: number, y: number): string {
    let id = this.cfg.get(field);
    if (!id) {
      id = `cfg_${field.replace(/\./g, '_')}`;
      this.cfg.set(field, id);
      this.nodes.push({ id, kind: 'settings', position: { x, y }, defaultConfig: { field } });
    }
    return id;
  }
  setting(field: string, to: string, toPort: string, x: number, y: number) {
    this.edges.push({ fromNodeId: this.cfgNode(field, x, y), fromPort: 'value', toNodeId: to, toPort });
  }
  value(field: string, x: number, y: number): Out {
    return [`@${this.cfgNode(field, x, y)}`, 'value'];
  }
}

export const fakeActions: ActionsSdk = {
  sinkStep(type, def) {
    return {
      type,
      label: type,
      icon: def.icon ?? '▶',
      inputs: def.inputs,
      defaultTrigger: def.defaultTrigger,
      defaults: def.defaults ?? (() => ({})),
      normalize: (raw) => ({ ...(def.defaults?.() ?? {}), ...(raw && typeof raw === 'object' ? (raw as object) : {}) }),
      build(b, _shape, ctx) {
        b.node('sink', def.nodeKind, 560, 0);
        for (const f of ctx.fire) b.wire(f[0], f[1], 'sink', def.entryPort ?? 'fire');
        (def.fields ?? []).forEach((field, j) => b.setting(field, 'sink', field, 280, j * 70));
        for (const [name, o] of Object.entries(ctx.inputs)) b.wire(o[0], o[1], 'sink', name);
      },
      preview: def.preview ?? (() => []),
      form: def.form,
    };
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

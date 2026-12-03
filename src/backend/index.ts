import type { BackendContext, BackendFactory } from '@vspark/plugin-sdk';
import { SpotifyClient } from '../core/client.js';
import { SCOPES } from '../shared/ids.js';
import { createNodes } from './nodes/index.js';
import { SpotifyService } from './service.js';

interface SpotifyIdentity {
  userId: string;
  product: string;
}

const factory: BackendFactory = (sdk) => {
  let ctx: BackendContext | undefined;
  const services = new Map<string, SpotifyService>();

  const nodes = createNodes(sdk, { service: (pid) => services.get(pid) });

  function startProject(projectId: string) {
    if (!ctx || services.has(projectId)) return;
    const handOffLeadMs = Number(ctx.config.handOffLeadMs ?? 8000);
    const svc = new SpotifyService(ctx, sdk.fetch, projectId, { handOffLeadMs });
    services.set(projectId, svc);
    svc.start();
  }

  function stopProject(projectId: string) {
    services.get(projectId)?.stop();
    services.delete(projectId);
  }

  return {
    activate(c) {
      ctx = c;

      c.accounts.defineProvider({
        id: 'spotify',
        label: 'account.provider',
        auth: {
          kind: 'oauth_pkce',
          authorizeUrl: 'https://accounts.spotify.com/authorize',
          tokenUrl: 'https://accounts.spotify.com/api/token',
          scopes: SCOPES,
          appFields: [{ path: 'clientId', control: 'text', label: 'account.clientId', hint: 'account.clientIdHint' }],
        },
        setupHelp: 'account.setupHelp',
        async fetchIdentity(tokens) {
          const client = new SpotifyClient({
            fetch: sdk.fetch,
            withToken: (fn) => fn(tokens.accessToken),
            invalidate: () => {},
          });
          const me = await client.me();
          const identity: SpotifyIdentity = { userId: me?.id ?? '', product: me?.product ?? '' };
          return { label: me?.display_name || me?.id || 'Spotify', identity: { ...identity } };
        },
      });

      c.nodes.register(...nodes);

      for (const pid of c.projects.loaded()) startProject(pid);
      c.projects.onLoaded(startProject);
      c.projects.onUnloaded(stopProject);
      c.accounts.onChanged((pid) => services.get(pid)?.poke());

      c.onDispose(() => {
        for (const pid of [...services.keys()]) stopProject(pid);
        ctx = undefined;
      });
    },
  };
};

export default factory;

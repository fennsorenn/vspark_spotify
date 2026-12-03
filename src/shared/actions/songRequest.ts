import type { ActionKindDef, ActionsSdk, FormField, PreviewToken } from '@vspark/plugin-sdk';
import { DEFAULT_REPLIES } from '../../core/reply.js';
import { normalizeRules } from '../../core/requestQueue.js';
import { K, PLUGIN_ID } from '../ids.js';
import { addCooldowns, addReply, addSource, isObj, normalizeTrigger, SOURCES, strOf, type Source } from './common.js';

const REJECT_KEYS = Object.keys(DEFAULT_REPLIES.rejected) as (keyof typeof DEFAULT_REPLIES.rejected)[];
const isSource = (v: unknown): v is Source => SOURCES.includes(v as Source);

export const SONG_REQUEST_FORM: readonly FormField[] = [
  { path: 'source', control: 'select', label: 'songRequest.source', options: SOURCES },
  { path: 'account', control: 'account', label: 'field.chatAccount', provider: 'overlive', when: (r) => r('source') !== 'trigger' },
  { path: 'command', control: 'text', label: 'field.command', when: (r) => r('source') === 'chat_command' },
  { path: 'aliases', control: 'text', label: 'field.aliases', when: (r) => r('source') === 'chat_command' },
  { path: 'reward', control: 'text', label: 'field.reward', when: (r) => r('source') === 'redemption' },
  { path: 'trigger', control: 'text', label: 'field.trigger', hint: 'field.triggerHint', when: (r) => r('source') === 'trigger' },
  { path: 'minRank', control: 'rank', label: 'field.minRank', when: (r) => r('source') === 'chat_command' },
  { path: 'cooldown', control: 'cooldown', label: 'field.globalCooldown' },
  { path: 'userCooldown.seconds', control: 'duration', label: 'field.userCooldown' },
  { path: 'rules.maxPerUser', control: 'number', label: 'rules.maxPerUser', min: 0 },
  { path: 'rules.maxLengthSec', control: 'duration', label: 'rules.maxLength' },
  { path: 'rules.maxQueueLength', control: 'number', label: 'rules.maxQueueLength', min: 0 },
  { path: 'rules.blockExplicit', control: 'toggle', label: 'rules.blockExplicit' },
  { path: 'rules.blocklist', control: 'list', label: 'rules.blocklist', hint: 'rules.blocklistHint' },
  { path: 'replyEnabled', control: 'toggle', label: 'field.replyEnabled' },
  {
    path: 'replies.queued',
    control: 'textarea',
    label: 'reply.queued',
    placeholders: ['user', 'title', 'artist', 'position'],
    when: (r) => r('replyEnabled') !== false,
  },
  ...REJECT_KEYS.map(
    (k): FormField => ({
      path: `replies.rejected.${k}`,
      control: 'text',
      label: `reply.rejected.${k}`,
      placeholders: ['user', 'query', 'title', 'artist', 'message'],
      when: (r) => r('replyEnabled') !== false,
    })
  ),
];

/** "Song request": a chat command, a channel-point redemption or a named
 *  trigger adds a song to the managed queue, with moderation rules, global and
 *  per-user cooldowns and chat replies. */
export function songRequestKind(a: ActionsSdk): ActionKindDef {
  const kind: ActionKindDef = {
    kind: `${PLUGIN_ID}_song_request`,
    label: 'Song request',
    icon: '🎵',
    fields: [{ path: 'source', class: 'shape' }],
    form: SONG_REQUEST_FORM,
    defaults: () => kind.normalize({}),
    normalize(raw) {
      const src = isObj(raw) ? raw : {};
      const source = isSource(src.source) ? src.source : 'chat_command';
      const replies = isObj(src.replies) ? src.replies : {};
      const rejected = isObj(replies.rejected) ? replies.rejected : {};
      return {
        ...src,
        ...normalizeTrigger(a, src, source, 'sr'),
        rules: normalizeRules(src.rules),
        replies: {
          queued: strOf(replies.queued) || DEFAULT_REPLIES.queued,
          rejected: Object.fromEntries(REJECT_KEYS.map((k) => [k, strOf(rejected[k]) || DEFAULT_REPLIES.rejected[k]])),
        },
      };
    },
    build(shape) {
      const source = isSource(shape.source) ? shape.source : 'chat_command';
      const b = new a.Tpl();
      const src = addSource(a, b, source);
      const passed = addCooldowns(a, b, src.pass, src, 1120);
      const x = 1960;
      b.node('request', K.requestAdd, x, 200);
      b.wire(passed[0], passed[1], 'request', 'fire');
      if (src.query) b.wire(src.query[0], src.query[1], 'request', 'query');
      if (src.user) b.wire(src.user[0], src.user[1], 'request', 'user');
      if (src.payload) b.wire(src.payload[0], src.payload[1], 'request', 'payload');
      for (const r of ['maxPerUser', 'maxLengthSec', 'maxQueueLength', 'blockExplicit', 'blocklist'])
        b.setting(`rules.${r}`, 'request', r, x - 280, 0);
      b.setting('replies.queued', 'request', 'replyQueued', x - 280, 0);
      b.setting('replies.rejected', 'request', 'replyRejected', x - 280, 0);
      addReply(a, b, ['request', 'replied'], ['request', 'reply'], x + 280);
      return b.out();
    },
    preview(s) {
      const source = s.source as Source;
      const headline =
        source === 'chat_command'
          ? a.commandNames(s.command, s.aliases).map((n) => ({ t: 'text' as const, text: `!${n}` }))
          : source === 'redemption'
            ? [{ t: 'text' as const, text: strOf(s.reward) || '—' }]
            : [{ t: 'msg' as const, key: 'preview.trigger', params: { name: strOf(s.trigger) || '—' } }];
      const rules = normalizeRules(s.rules);
      const meta: PreviewToken[] = [
        { t: 'msg', key: 'preview.perUser', params: { n: rules.maxPerUser || '∞' } },
        { t: 'msg', key: 'preview.maxLength', params: { s: rules.maxLengthSec || '∞' } },
      ];
      if (rules.blockExplicit) meta.push({ t: 'msg', key: 'preview.noExplicit' });
      return { headline, lines: [meta] };
    },
  };
  return kind;
}

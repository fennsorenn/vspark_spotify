import type { ActionsSdk, FormField, PreviewToken, StepTypeDef } from '@vspark/plugin-sdk';
import { DEFAULT_REPLIES } from '../../core/reply.js';
import { normalizeRules } from '../../core/requestQueue.js';
import { K, PLUGIN_ID } from '../ids.js';
import { addReply, displayOf, isObj, normalizeReply, strOf, wireInput } from './common.js';

const REJECT_KEYS = Object.keys(DEFAULT_REPLIES.rejected) as (keyof typeof DEFAULT_REPLIES.rejected)[];

export const SONG_REQUEST = `${PLUGIN_ID}_song_request`;

export const SONG_REQUEST_FORM: readonly FormField[] = [
  { path: 'rules.maxPerUser', control: 'number', label: 'rules.maxPerUser', min: 0 },
  { path: 'rules.maxLengthSec', control: 'duration', label: 'rules.maxLength' },
  { path: 'rules.maxQueueLength', control: 'number', label: 'rules.maxQueueLength', min: 0 },
  { path: 'rules.blockExplicit', control: 'toggle', label: 'rules.blockExplicit' },
  { path: 'rules.blocklist', control: 'list', label: 'rules.blocklist', hint: 'rules.blocklistHint' },
  { path: 'replyEnabled', control: 'toggle', label: 'field.replyEnabled' },
  { path: 'account', control: 'account', label: 'field.chatAccount', provider: 'overlive', when: (r) => r('replyEnabled') !== false },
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

/**
 * "Song request" step: adds the song (text or link) to the managed queue,
 * with moderation rules and chat replies. Who may request and how often is
 * the action's options (rank, cooldowns), not the step's. The song comes
 * from the trigger's text (a chat command's arguments, a redemption's text);
 * a named trigger's payload may carry the song and the user instead.
 */
export function songRequestStep(a: ActionsSdk): StepTypeDef {
  const step: StepTypeDef = {
    type: SONG_REQUEST,
    label: 'Song request',
    icon: '🎵',
    defaultTrigger: 'chat_command',
    inputs: [
      { name: 'query', type: 'text', required: true, label: 'input.query', from: 'text' },
      { name: 'user', type: 'user', label: 'input.user', from: 'user' },
      { name: 'payload', type: 'record', label: 'input.payload', from: 'payload' },
    ],
    form: SONG_REQUEST_FORM,
    defaults: () => step.normalize({}),
    normalize(raw) {
      const src = isObj(raw) ? raw : {};
      const replies = isObj(src.replies) ? src.replies : {};
      const rejected = isObj(replies.rejected) ? replies.rejected : {};
      return {
        ...src,
        ...normalizeReply(src),
        rules: normalizeRules(src.rules),
        replies: {
          queued: strOf(replies.queued) || DEFAULT_REPLIES.queued,
          rejected: Object.fromEntries(REJECT_KEYS.map((k) => [k, strOf(rejected[k]) || DEFAULT_REPLIES.rejected[k]])),
        },
      };
    },
    build(b, _shape, ctx) {
      b.node('request', K.requestAdd, 280, 0);
      for (const f of ctx.fire) b.wire(f[0], f[1], 'request', 'fire');
      wireInput(b, displayOf(ctx.inputs.query), 'request', 'query');
      wireInput(b, displayOf(ctx.inputs.user), 'request', 'user');
      wireInput(b, displayOf(ctx.inputs.payload), 'request', 'payload');
      for (const r of ['maxPerUser', 'maxLengthSec', 'maxQueueLength', 'blockExplicit', 'blocklist'])
        b.setting(`rules.${r}`, 'request', r, 0, 280);
      b.setting('replies.queued', 'request', 'replyQueued', 0, 280);
      b.setting('replies.rejected', 'request', 'replyRejected', 0, 280);
      addReply(a, b, [['request', 'replied']], ['request', 'reply'], 560);
    },
    preview(s) {
      const rules = normalizeRules(s.rules);
      const out: PreviewToken[] = [
        { t: 'msg', key: 'preview.perUser', params: { n: rules.maxPerUser || '∞' } },
        { t: 'msg', key: 'preview.maxLength', params: { s: rules.maxLengthSec || '∞' } },
      ];
      if (rules.blockExplicit) out.push({ t: 'msg', key: 'preview.noExplicit' });
      return out;
    },
  };
  return step;
}

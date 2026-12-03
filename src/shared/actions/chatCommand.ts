import type { ActionKindDef, ActionsSdk, FormField } from '@vspark/plugin-sdk';
import { K, PLUGIN_ID } from '../ids.js';
import { addCooldowns, addReply, addSource, isObj, normalizeTrigger, numOf, strOf } from './common.js';

export const OPERATIONS = ['current_song', 'wrong_song', 'remove', 'queue', 'skip'] as const;
export type Operation = (typeof OPERATIONS)[number];
const isOp = (v: unknown): v is Operation => OPERATIONS.includes(v as Operation);

const DEFAULTS: Record<Operation, { command: string; minRank: string; reply: string; replyFail?: string }> = {
  current_song: { command: 'song', minRank: 'everyone', reply: '@${user} now playing: ${title} — ${artist} ${trackUrl}' },
  wrong_song: {
    command: 'wrongsong',
    minRank: 'everyone',
    reply: '@${user} removed "${title}" from the queue',
    replyFail: '@${user} you have no request to remove',
  },
  remove: {
    command: 'srremove',
    minRank: 'mod',
    reply: 'Removed #${position}: "${title}" (requested by ${requestedBy})',
    replyFail: '@${user} there is no request #${position}',
  },
  queue: { command: 'queue', minRank: 'everyone', reply: '@${user} up next: ${summary}' },
  skip: { command: 'skip', minRank: 'mod', reply: 'Skipped.' },
};

export const CHAT_COMMAND_FORM: readonly FormField[] = [
  { path: 'operation', control: 'select', label: 'chatCommand.operation', options: OPERATIONS },
  { path: 'account', control: 'account', label: 'field.chatAccount', provider: 'overlive' },
  { path: 'command', control: 'text', label: 'field.command' },
  { path: 'aliases', control: 'text', label: 'field.aliases' },
  { path: 'minRank', control: 'rank', label: 'field.minRank' },
  { path: 'cooldown', control: 'cooldown', label: 'field.globalCooldown' },
  { path: 'userCooldown.seconds', control: 'duration', label: 'field.userCooldown' },
  { path: 'queueLimit', control: 'number', label: 'chatCommand.queueLimit', min: 1, max: 10, when: (r) => r('operation') === 'queue' },
  { path: 'replyEnabled', control: 'toggle', label: 'field.replyEnabled' },
  { path: 'reply', control: 'text', label: 'chatCommand.reply', placeholders: ['user', 'title', 'artist', 'trackUrl', 'position', 'summary'] },
  {
    path: 'replyFail',
    control: 'text',
    label: 'chatCommand.replyFail',
    placeholders: ['user', 'position'],
    when: (r) => r('operation') === 'wrong_song' || r('operation') === 'remove',
  },
];

/** "Spotify chat command": `!song`, `!wrongsong`, `!srremove <n>`, `!queue`, `!skip`. */
export function chatCommandKind(a: ActionsSdk): ActionKindDef {
  const kind: ActionKindDef = {
    kind: `${PLUGIN_ID}_chat_command`,
    label: 'Spotify chat command',
    icon: '🎧',
    fields: [{ path: 'operation', class: 'shape' }],
    form: CHAT_COMMAND_FORM,
    defaults: () => kind.normalize({}),
    normalize(raw) {
      const src = isObj(raw) ? raw : {};
      const operation = isOp(src.operation) ? src.operation : 'current_song';
      const d = DEFAULTS[operation];
      return {
        ...src,
        ...normalizeTrigger(a, { minRank: d.minRank, ...src }, 'chat_command', d.command),
        operation,
        queueLimit: Math.min(10, Math.max(1, Math.floor(numOf(src.queueLimit, 5, 1)))),
        reply: strOf(src.reply) || d.reply,
        replyFail: strOf(src.replyFail) || (d.replyFail ?? ''),
      };
    },
    build(shape) {
      const op = isOp(shape.operation) ? shape.operation : 'current_song';
      const b = new a.Tpl();
      const src = addSource(a, b, 'chat_command');
      const passed = addCooldowns(a, b, src.pass, src, 1120);
      const x = 1960;

      if (op === 'wrong_song' || op === 'remove') {
        b.node('remove', K.requestRemove, x, 200, { mode: op === 'remove' ? 'position' : 'last_of_user' });
        b.wire(passed[0], passed[1], 'remove', 'fire');
        b.wire('trigger', 'displayName', 'remove', 'user');
        if (op === 'remove') b.wire('trigger', 'args', 'remove', 'position');
        b.setting('reply', 'remove', 'replyRemoved', x - 280, 0);
        b.setting('replyFail', 'remove', 'replyNotFound', x - 280, 0);
        addReply(a, b, ['remove', 'replied'], ['remove', 'reply'], x + 280);
        return b.out();
      }

      // current_song / queue / skip: an optional action, then a formatted reply.
      let fire = passed;
      if (op === 'skip') {
        b.node('skip', K.requestSkip, x, 200);
        b.wire(passed[0], passed[1], 'skip', 'fire');
        fire = ['skip', 'done'];
      }
      b.node('fmt', 'text_format', x + 280, 420, { fields: ['user'] });
      b.setting('reply', 'fmt', 'template', x, 560);
      b.wire('trigger', 'displayName', 'fmt', 'user');
      if (op === 'current_song') {
        b.node('np', K.nowPlaying, x, 640);
        b.wire('np', 'data', 'fmt', 'values');
      } else if (op === 'queue') {
        b.node('q', K.queue, x, 640);
        b.setting('queueLimit', 'q', 'limit', x - 280, 640);
        b.wire('q', 'data', 'fmt', 'values');
      }
      addReply(a, b, fire, ['fmt', 'text'], x + 560);
      return b.out();
    },
    preview(s) {
      return {
        headline: a.commandNames(s.command, s.aliases).map((n) => ({ t: 'text' as const, text: `!${n}` })),
        lines: [[{ t: 'msg', key: `chatCommand.op.${strOf(s.operation)}` }]],
      };
    },
  };
  return kind;
}

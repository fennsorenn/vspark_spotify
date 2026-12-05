import type { ActionsSdk, FormField, Out, StepInput, StepTypeDef } from '@vspark/plugin-sdk';
import { K, PLUGIN_ID } from '../ids.js';
import { addReply, isObj, normalizeReply, numOf, strOf, wireInput } from './common.js';

export const OPERATIONS = ['current_song', 'wrong_song', 'remove', 'queue', 'skip'] as const;
export type Operation = (typeof OPERATIONS)[number];

/** Per operation: the step id (the former Action kind's id, so converted
 *  actions keep their name), the chat command its preset uses, who may use it
 *  by default, and the default replies. */
export const COMMANDS: Record<
  Operation,
  { type: string; label: string; icon: string; command: string; minRank: string; reply: string; replyFail?: string }
> = {
  current_song: {
    type: `${PLUGIN_ID}_current_song`,
    label: 'Current song',
    icon: '🎵',
    command: 'song',
    minRank: 'everyone',
    reply: '@${user} now playing: ${title} — ${artist} ${trackUrl}',
  },
  wrong_song: {
    type: `${PLUGIN_ID}_wrong_song`,
    label: 'Wrong song',
    icon: '↩️',
    command: 'wrongsong',
    minRank: 'everyone',
    reply: '@${user} removed "${title}" from the queue',
    replyFail: '@${user} you have no request to remove',
  },
  remove: {
    type: `${PLUGIN_ID}_remove_request`,
    label: 'Remove request',
    icon: '🗑️',
    command: 'srremove',
    minRank: 'mod',
    reply: 'Removed #${position}: "${title}" (requested by ${requestedBy})',
    replyFail: '@${user} there is no request #${position}',
  },
  queue: {
    type: `${PLUGIN_ID}_show_queue`,
    label: 'Show queue',
    icon: '📋',
    command: 'queue',
    minRank: 'everyone',
    reply: '@${user} up next: ${summary}',
  },
  skip: { type: `${PLUGIN_ID}_skip`, label: 'Skip song', icon: '⏭️', command: 'skip', minRank: 'mod', reply: 'Skipped.' },
};

const USER: StepInput = { name: 'user', type: 'text', label: 'input.user', default: '${user}' };

/** What each operation needs from the trigger. */
const INPUTS: Record<Operation, readonly StepInput[]> = {
  current_song: [USER],
  wrong_song: [{ ...USER, required: true }],
  remove: [{ name: 'position', type: 'number', required: true, label: 'input.position', default: '${message}' }, USER],
  queue: [USER],
  skip: [],
};

/** What each operation's reply can use: the values its node fills (now
 *  playing; the removed request; the queue) and the viewer. */
const REPLY_PLACEHOLDERS: Record<Operation, readonly string[]> = {
  current_song: ['user', 'title', 'artist', 'album', 'trackUrl', 'requestedBy'],
  wrong_song: ['user', 'title', 'artist', 'position', 'requestedBy'],
  remove: ['user', 'title', 'artist', 'position', 'requestedBy'],
  queue: ['user', 'count', 'next', 'summary'],
  skip: ['user'],
};

const formFor = (op: Operation): readonly FormField[] => [
  ...(op === 'queue' ? [{ path: 'queueLimit', control: 'number', label: 'chatCommand.queueLimit', min: 1, max: 10 } as FormField] : []),
  { path: 'replyEnabled', control: 'toggle', label: 'field.replyEnabled' },
  { path: 'account', control: 'account', label: 'field.chatAccount', provider: 'overlive', when: (r) => r('replyEnabled') !== false },
  {
    path: 'reply',
    control: 'text',
    label: 'chatCommand.reply',
    placeholders: REPLY_PLACEHOLDERS[op],
    when: (r) => r('replyEnabled') !== false,
  },
  ...(op === 'wrong_song' || op === 'remove'
    ? [
        {
          path: 'replyFail',
          control: 'text',
          label: 'chatCommand.replyFail',
          placeholders: ['user', 'position'],
          when: (r) => r('replyEnabled') !== false,
        } as FormField,
      ]
    : []),
];

/** The queue commands as steps: current song, wrong song, remove request,
 *  show queue, skip (decided: user, 2026-12-04 — one per command). */
export function commandSteps(a: ActionsSdk): StepTypeDef[] {
  return OPERATIONS.map((op) => commandStep(a, op));
}

export function commandStep(a: ActionsSdk, op: Operation): StepTypeDef {
  const c = COMMANDS[op];
  const step: StepTypeDef = {
    type: c.type,
    label: c.label,
    icon: c.icon,
    defaultTrigger: 'chat_command',
    inputs: INPUTS[op],
    form: formFor(op),
    defaults: () => step.normalize({}),
    normalize(raw) {
      const src = isObj(raw) ? raw : {};
      return {
        ...src,
        ...normalizeReply(src),
        ...(op === 'queue' ? { queueLimit: Math.min(10, Math.max(1, Math.floor(numOf(src.queueLimit, 5, 1)))) } : {}),
        reply: strOf(src.reply) || c.reply,
        ...(c.replyFail !== undefined ? { replyFail: strOf(src.replyFail) || c.replyFail } : {}),
      };
    },
    build(b, _shape, ctx) {
      const user = ctx.inputs.user;
      if (op === 'wrong_song' || op === 'remove') {
        b.node('remove', K.requestRemove, 280, 0, { mode: op === 'remove' ? 'position' : 'last_of_user' });
        for (const f of ctx.fire) b.wire(f[0], f[1], 'remove', 'fire');
        wireInput(b, user, 'remove', 'user');
        if (op === 'remove') wireInput(b, ctx.inputs.position, 'remove', 'position');
        b.setting('reply', 'remove', 'replyRemoved', 0, 280);
        b.setting('replyFail', 'remove', 'replyNotFound', 0, 350);
        addReply(a, b, [['remove', 'replied']], ['remove', 'reply'], 560);
        return;
      }
      // current song / queue / skip: an optional action, then a formatted reply.
      let fire: Out[] = ctx.fire;
      if (op === 'skip') {
        b.node('skip', K.requestSkip, 280, 0);
        for (const f of ctx.fire) b.wire(f[0], f[1], 'skip', 'fire');
        fire = [['skip', 'done']];
      }
      b.node('fmt', 'text_format', 560, 280, { fields: ['user'] });
      b.setting('reply', 'fmt', 'template', 280, 420);
      wireInput(b, user, 'fmt', 'user');
      if (op === 'current_song') {
        b.node('np', K.nowPlaying, 280, 560);
        b.wire('np', 'data', 'fmt', 'values');
      } else if (op === 'queue') {
        b.node('q', K.queue, 280, 560);
        b.setting('queueLimit', 'q', 'limit', 0, 560);
        b.wire('q', 'data', 'fmt', 'values');
      }
      addReply(a, b, fire, ['fmt', 'text'], 840);
    },
    preview: () => [{ t: 'msg', key: `chatCommand.op.${op}` }],
  };
  return step;
}

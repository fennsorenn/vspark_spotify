import type { ActionSettings, LegacyConverter } from '@vspark/plugin-sdk';
import { PLUGIN_ID } from '../ids.js';
import { COMMANDS, OPERATIONS } from './commands.js';
import { SONG_REQUEST } from './songRequest.js';
import { isObj, strOf } from './common.js';

/** The action options of a former kind (rank only where a chat command gated it). */
function options(s: ActionSettings, chat: boolean): ActionSettings {
  return {
    ...(chat ? { minRank: s.minRank } : {}),
    cooldown: isObj(s.cooldown) ? s.cooldown : { seconds: 0, group: '' },
    userCooldown: isObj(s.userCooldown) ? s.userCooldown : { seconds: 0 },
  };
}

const chatTrigger = (s: ActionSettings, command: string) => ({
  type: 'chat_command',
  account: strOf(s.account),
  command: strOf(s.command) || command,
  aliases: strOf(s.aliases),
});

/** Step settings carried over from a former kind (its own fields). */
const reply = (s: ActionSettings) => ({ account: strOf(s.account), replyEnabled: s.replyEnabled !== false });

/**
 * Actions stored with the API 1 kinds → trigger → steps (run once by vspark
 * at boot). The former all-in-one "Spotify chat command" is dropped
 * (decided: user, 2026-12-04); every other kind keeps its settings.
 */
export const LEGACY_CONVERTERS: Record<string, LegacyConverter> = {
  [`${PLUGIN_ID}_chat_command`]: () => null,
  [SONG_REQUEST]: (s) => {
    const source = s.source === 'redemption' || s.source === 'trigger' ? s.source : 'chat_command';
    const trigger =
      source === 'chat_command'
        ? chatTrigger(s, 'sr')
        : source === 'redemption'
          ? { type: 'redemption', account: strOf(s.account), reward: strOf(s.reward) }
          : { type: 'named_trigger', name: strOf(s.trigger) };
    // A named trigger's song / requester: the keys the request node read
    // (it still falls back to the others when these render empty).
    const inputs = source === 'trigger' ? { inputs: { query: '${payload.message}', user: '${payload.displayName}' } } : {};
    return {
      trigger,
      steps: [{ type: SONG_REQUEST, ...reply(s), rules: s.rules, replies: s.replies, ...inputs }],
      options: options(s, source === 'chat_command'),
    };
  },
  ...Object.fromEntries(
    OPERATIONS.map((op): [string, LegacyConverter] => {
      const c = COMMANDS[op];
      return [
        c.type,
        (s) => ({
          trigger: chatTrigger(s, c.command),
          steps: [{ type: c.type, ...reply(s), reply: s.reply, replyFail: s.replyFail, queueLimit: s.queueLimit }],
          options: options(s, true),
        }),
      ];
    })
  ),
};

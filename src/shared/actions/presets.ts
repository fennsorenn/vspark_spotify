import type { ActionPresetDef } from '@vspark/plugin-sdk';
import { PLUGIN_ID } from '../ids.js';
import { COMMANDS, OPERATIONS } from './commands.js';
import { SONG_REQUEST } from './songRequest.js';

/** No global cooldown: one viewer's request must not block the others (the
 *  former Spotify kinds started at 0 too; chat command presets otherwise
 *  start at the host's 10 s). */
const NO_COOLDOWN = { cooldown: { seconds: 0, group: '' } };

/** Ready-made actions: the chat commands of a song-request setup, and a
 *  channel-point song request. */
export const PRESETS: ActionPresetDef[] = [
  {
    id: `${PLUGIN_ID}_sr`,
    label: `presets.${PLUGIN_ID}_sr.label`,
    icon: '🎵',
    trigger: { type: 'chat_command', command: 'sr' },
    steps: [{ type: SONG_REQUEST }],
    options: NO_COOLDOWN,
  },
  {
    id: `${PLUGIN_ID}_sr_redemption`,
    label: `presets.${PLUGIN_ID}_sr_redemption.label`,
    icon: '🎁',
    trigger: { type: 'redemption' },
    steps: [{ type: SONG_REQUEST }],
    options: NO_COOLDOWN,
  },
  ...OPERATIONS.map((op): ActionPresetDef => {
    const c = COMMANDS[op];
    const id = `${PLUGIN_ID}_cmd_${c.command}`;
    return {
      id,
      label: `presets.${id}.label`,
      icon: c.icon,
      trigger: { type: 'chat_command', command: c.command },
      steps: [{ type: c.type }],
      options: { ...NO_COOLDOWN, minRank: c.minRank },
    };
  }),
];

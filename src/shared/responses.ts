import type { ResponseTypeDef } from '@vspark/plugin-sdk';
import { K } from './ids.js';

/** Spotify responses for every Action kind that has a response (Hotkey, Chat
 *  keyword, Keyword combo, Redemption, Named trigger). */
export const RESPONSE_TYPES: Record<string, ResponseTypeDef> = {
  [K.toggle]: { nodeKind: K.toggle, entryPort: 'fire', fields: [], form: [], label: 'response.toggle' },
  [K.play]: { nodeKind: K.play, entryPort: 'fire', fields: [], form: [], label: 'response.play' },
  [K.pause]: { nodeKind: K.pause, entryPort: 'fire', fields: [], form: [], label: 'response.pause' },
  [K.next]: { nodeKind: K.next, entryPort: 'fire', fields: [], form: [], label: 'response.next' },
  [K.previous]: { nodeKind: K.previous, entryPort: 'fire', fields: [], form: [], label: 'response.previous' },
  [K.like]: { nodeKind: K.like, entryPort: 'fire', fields: [], form: [], label: 'response.like' },
  [K.volume]: {
    nodeKind: K.volume,
    entryPort: 'fire',
    fields: ['volume', 'step'],
    label: 'response.volume',
    form: [
      { path: 'volume', control: 'slider', label: 'field.volume', min: 0, max: 100, step: 1 },
      { path: 'step', control: 'number', label: 'field.volumeStep', hint: 'field.volumeStepHint', min: -100, max: 100 },
    ],
  },
  [K.playlistAdd]: {
    nodeKind: K.playlistAdd,
    entryPort: 'fire',
    fields: ['playlist'],
    label: 'response.playlistAdd',
    form: [{ path: 'playlist', control: 'text', label: 'field.playlist', hint: 'field.playlistHint' }],
  },
  [K.requestSkip]: { nodeKind: K.requestSkip, entryPort: 'fire', fields: [], form: [], label: 'response.requestSkip' },
  [K.requestClear]: { nodeKind: K.requestClear, entryPort: 'fire', fields: [], form: [], label: 'response.requestClear' },
};

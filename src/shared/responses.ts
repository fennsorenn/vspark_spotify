import type { ActionsSdk, StepTypeDef } from '@vspark/plugin-sdk';
import { K } from './ids.js';

/** The playback controls as steps: each fires one Spotify node. Same ids as
 *  the former response types, so actions converted from API 1 keep them. */
export function playbackSteps(a: ActionsSdk): StepTypeDef[] {
  const simple = (kind: string, icon: string) => a.sinkStep(kind, { nodeKind: kind, icon });
  return [
    simple(K.toggle, '⏯️'),
    simple(K.play, '▶️'),
    simple(K.pause, '⏸️'),
    simple(K.next, '⏭️'),
    simple(K.previous, '⏮️'),
    simple(K.like, '💚'),
    a.sinkStep(K.volume, {
      nodeKind: K.volume,
      icon: '🔊',
      fields: ['volume', 'step'],
      defaults: () => ({ volume: 50, step: 0 }),
      form: [
        { path: 'volume', control: 'slider', label: 'field.volume', min: 0, max: 100, step: 1 },
        { path: 'step', control: 'number', label: 'field.volumeStep', hint: 'field.volumeStepHint', min: -100, max: 100 },
      ],
    }),
    a.sinkStep(K.playlistAdd, {
      nodeKind: K.playlistAdd,
      icon: '➕',
      fields: ['playlist'],
      defaults: () => ({ playlist: '' }),
      form: [{ path: 'playlist', control: 'text', label: 'field.playlist', hint: 'field.playlistHint' }],
    }),
    simple(K.requestSkip, '⏭️'),
    simple(K.requestClear, '🧹'),
  ];
}

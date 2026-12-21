// shared.mjs — loaded by the backend and the editor. Pure declarations.
// Plugin API 2: steps (what an action does), presets and legacy converters;
// the triggers are vspark's own (chat command, redemption, hotkey, …).
import type { SharedFactory } from '@vspark/plugin-sdk';
import { commandSteps } from './actions/commands.js';
import { LEGACY_CONVERTERS } from './actions/legacy.js';
import { PRESETS } from './actions/presets.js';
import { songRequestStep } from './actions/songRequest.js';
import { COMPOSITE_PRESETS, COMPOSITE_TYPES, songOf } from './composites.js';
import { PLUGIN_ID } from './ids.js';
import { playbackSteps } from './responses.js';

// The cover of the song playing, project-wide: a dynamic colour set can
// follow it (vspark 0.23, SDK 0.2.5; older hosts ignore it).
const PICTURE_SOURCES = [
  {
    id: `${PLUGIN_ID}_song`,
    name: 'pictureSource.song',
    picture: (f: Record<string, unknown>) => songOf(f)?.coverUrl || null,
  },
];

const factory: SharedFactory = (sdk) => {
  const out = {
    stepTypes: [songRequestStep(sdk.actions), ...commandSteps(sdk.actions), ...playbackSteps(sdk.actions)],
    actionPresets: PRESETS,
    legacyConverters: LEGACY_CONVERTERS,
    compositeTypes: COMPOSITE_TYPES,
    compositePresets: COMPOSITE_PRESETS,
    pictureSources: PICTURE_SOURCES,
  };
  return out;
};

export default factory;

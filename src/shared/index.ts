// shared.mjs — loaded by the backend and the editor. Pure declarations.
// Plugin API 2: steps (what an action does), presets and legacy converters;
// the triggers are vspark's own (chat command, redemption, hotkey, …).
import type { SharedFactory } from '@vspark/plugin-sdk';
import { commandSteps } from './actions/commands.js';
import { LEGACY_CONVERTERS } from './actions/legacy.js';
import { PRESETS } from './actions/presets.js';
import { songRequestStep } from './actions/songRequest.js';
import { COMPOSITE_PRESETS, COMPOSITE_TYPES } from './composites.js';
import { playbackSteps } from './responses.js';

const factory: SharedFactory = (sdk) => ({
  stepTypes: [songRequestStep(sdk.actions), ...commandSteps(sdk.actions), ...playbackSteps(sdk.actions)],
  actionPresets: PRESETS,
  legacyConverters: LEGACY_CONVERTERS,
  compositeTypes: COMPOSITE_TYPES,
  compositePresets: COMPOSITE_PRESETS,
});

export default factory;

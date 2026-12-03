// shared.mjs — loaded by the backend and the editor. Pure declarations.
import type { SharedFactory } from '@vspark/plugin-sdk';
import { chatCommandKind } from './actions/chatCommand.js';
import { songRequestKind } from './actions/songRequest.js';
import { COMPOSITE_PRESETS, COMPOSITE_TYPES } from './composites.js';
import { RESPONSE_TYPES } from './responses.js';

const factory: SharedFactory = (sdk) => ({
  responseTypes: RESPONSE_TYPES,
  actionKinds: [songRequestKind(sdk.actions), chatCommandKind(sdk.actions)],
  compositeTypes: COMPOSITE_TYPES,
  compositePresets: COMPOSITE_PRESETS,
});

export default factory;

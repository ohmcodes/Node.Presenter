// /:token/live — projector / TV program output. Renders state.programSlide; no UI.
import { startOutput } from './output.js';

startOutput({ role: 'live', kind: 'program' });

// Only store task metadata, never the active session or CSRF value.
export function checkpointState(state) {
  return {
    created: [...state.created], buffer: state.buffer, sourceRenamed: [...state.sourceRenamed],
    verified: state.verified, intent: state.intent || null, moveRequests: state.moveRequests
  };
}
export function createIntent(kind, title, privacy, ids) {
  return { kind, title, privacy, existing: [...ids] };
}

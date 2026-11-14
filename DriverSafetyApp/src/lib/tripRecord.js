// Puts one finished trip into a single record, ready for the trip upload (US-12).
// `samples` arrive newest first (the order the Active Trip list shows them),
// so they are reversed into the order they were recorded.
export function buildTripRecord({ tripId, startTime, endTime, samples }) {
  return {
    tripId, // created on the server when the trip started (AB#85)
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    samples: [...samples].reverse(),
  };
}

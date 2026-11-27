// Whether the Driver has a trip being recorded right now. The Driver home screen sets it when a
// trip starts and clears it when the trip ends (or the screen goes away); the Log Out menu reads it
// to decide between the confirmation dialog and the "trip in progress" warning.
//
// It lives in memory only: a trip is not stored anywhere yet, so after the app is closed
// there is no trip left to protect. It is a plain module, not React state, because the menu
// is mounted by the root layout, outside the Driver screen.
let inProgress = false;

function isTripInProgress() {
  return inProgress;
}

function setTripInProgress(value) {
  inProgress = value === true;
}

module.exports = { isTripInProgress, setTripInProgress };

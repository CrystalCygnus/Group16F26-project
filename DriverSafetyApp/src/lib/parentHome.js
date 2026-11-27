// What the Parent home screen shows while no driver is linked. The backend has no
// endpoint that lists a Parent's linked drivers yet, so this is the only state for now.
const PARENT_EMPTY_STATE = Object.freeze({
  title: 'No linked drivers yet',
  message: 'When a driver invites you, they will appear here.',
});

module.exports = { PARENT_EMPTY_STATE };

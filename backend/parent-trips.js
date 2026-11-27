// UC-11 View Trip History for a Parent (read only). A Parent sees the completed trips of the
// Drivers linked to them in parentdriverlinks (created when the Driver's invitation is
// accepted), and nothing else.
//
// The trip queries are the Driver ones from trips.js, called unchanged per linked Driver:
//   listCompletedTrips   (US-17, Trip History)
//   getTripDetails       (US-18, Trip Details)
// so a trip looks the same to the Parent as to the Driver, plus who drove it
// ({ driverId, driverName }).

const { listCompletedTrips, getTripDetails } = require('./trips');

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

function validId(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 4294967295;
}

// Newest first, the same order as the Driver's own list (start time, then trip ID).
function newestFirst(a, b) {
  if (a.startTime !== b.startTime) return a.startTime < b.startTime ? 1 : -1; // ISO strings sort by time
  return b.tripId - a.tripId;
}

// The completed trips of every Driver linked to this Parent, newest first. A Parent with no
// linked Driver gets an empty list. The Parent comes from the login token (never from the request),
// and a Driver is reached only through a parentdriverlinks row of that Parent.
async function listLinkedDriversTrips(pool, parentId) {
  if (!validId(parentId)) throw apiError(400, 'parentId must be a positive integer.');
  const [drivers] = await pool.execute(
    `SELECT pl.driver_id, u.full_name
     FROM parentdriverlinks pl
     JOIN users u ON u.user_id = pl.driver_id
     WHERE pl.parent_id = ?
     ORDER BY pl.driver_id`,
    [parentId]
  );
  const trips = [];
  for (const driver of drivers) {
    for (const trip of await listCompletedTrips(pool, driver.driver_id)) {
      trips.push({ ...trip, driverId: driver.driver_id, driverName: driver.full_name });
    }
  }
  return trips.sort(newestFirst);
}

// One completed trip of a linked Driver. A trip that does not exist, is not completed or belongs to a
// Driver who is not linked to this Parent all answer the same 404, so a Parent cannot probe
// for other people's trips.
async function getLinkedDriverTripDetails(pool, parentId, tripId) {
  if (!validId(parentId)) throw apiError(400, 'parentId must be a positive integer.');
  if (!validId(tripId)) throw apiError(400, 'tripId must be a positive integer.');
  const [owners] = await pool.execute(
    `SELECT dv.driver_id, u.full_name
     FROM trips t
     JOIN drivervehicles dv ON dv.link_id = t.link_id
     JOIN parentdriverlinks pl ON pl.driver_id = dv.driver_id
     JOIN users u ON u.user_id = dv.driver_id
     WHERE t.trip_id = ? AND pl.parent_id = ?
     LIMIT 1`,
    [tripId, parentId]
  );
  if (!owners.length) throw apiError(404, 'Trip not found.');
  const trip = await getTripDetails(pool, owners[0].driver_id, tripId);
  return { ...trip, driverId: owners[0].driver_id, driverName: owners[0].full_name };
}

module.exports = { listLinkedDriversTrips, getLinkedDriverTripDetails };

import AsyncStorage from '@react-native-async-storage/async-storage';

// US-10: trip samples are kept on the phone so none are lost if the signal
// drops or the app closes. Uploading them to the server comes later (US-11 / US-12).
const CURRENT_TRIP_KEY = 'currentTrip';
const UNSENT_TRIPS_KEY = 'unsentTrips';

// Saves the trip that is in progress (overwrites the previous copy).
export async function saveCurrentTrip(trip) {
  await AsyncStorage.setItem(CURRENT_TRIP_KEY, JSON.stringify(trip));
}

// Returns the trip that was in progress when the app last closed, or null.
export async function loadCurrentTrip() {
  const value = await AsyncStorage.getItem(CURRENT_TRIP_KEY);
  return value ? JSON.parse(value) : null;
}

// Moves a finished trip to the list of trips waiting to be uploaded.
export async function finishCurrentTrip(trip) {
  const value = await AsyncStorage.getItem(UNSENT_TRIPS_KEY);
  const unsent = value ? JSON.parse(value) : [];
  unsent.push(trip);
  await AsyncStorage.setItem(UNSENT_TRIPS_KEY, JSON.stringify(unsent));
  await AsyncStorage.removeItem(CURRENT_TRIP_KEY);
}

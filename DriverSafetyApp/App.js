import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
import { finishCurrentTrip, loadCurrentTrip, saveCurrentTrip } from './tripStorage';
 
const RECORD_INTERVAL_MS = 1000; // UC-1: record once per second
const SAVE_EVERY_N_SAMPLES = 5; // write the trip to the phone's storage every 5 seconds
 
function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}
 
export default function App() {
  const [screen, setScreen] = useState('home'); // home | active
  const [records, setRecords] = useState([]);
  const [lastTrips, setLastTrips] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const recordTimer = useRef(null);
  const clockTimer = useRef(null);
  const accelRef = useRef({ x: 0, y: 0, z: 0 });
  const accelSub = useRef(null);
  const startedAt = useRef(null);
  const posRef = useRef(null); // latest GPS position from watchPositionAsync
  const posSub = useRef(null);
  const samplesRef = useRef([]); // all samples of the current trip, oldest first
  const lastSave = useRef(Promise.resolve()); // the most recent write to storage
 
  useEffect(() => {
    recoverInterruptedTrip();
    return () => stopRecording();
  }, []);

  // If the app was closed during a trip, keep the samples that were already saved.
  async function recoverInterruptedTrip() {
    try {
      const trip = await loadCurrentTrip();
      if (!trip) return;
      await finishCurrentTrip({ ...trip, endedAt: null, interrupted: true });
      Alert.alert(
        'Unfinished trip found',
        `A trip was interrupted. ${trip.samples.length} records were kept on this phone.`
      );
    } catch (e) {
      console.warn('Could not recover the last trip', e);
    }
  }

  function persistTrip() {
    const trip = { startedAt: startedAt.current.toISOString(), samples: [...samplesRef.current] };
    // Chain the writes so they finish in order.
    lastSave.current = lastSave.current
      .then(() => saveCurrentTrip(trip))
      .catch((e) => console.warn('Could not save trip data on the phone', e));
  }
 
  // Takes one sample from the latest GPS position and accelerometer reading.
  // A timer calls it once per second, so samples stay evenly spaced even if a GPS fix is slow.
  function recordOnce() {
    const pos = posRef.current;
    if (!pos) return; // no GPS fix yet
    const a = accelRef.current;
    const sample = {
        // Stored at full precision so the route can be drawn and the trip scored later.
        timestamp: new Date().toISOString(),
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speed: Math.max(0, (pos.coords.speed ?? 0) * 3.6), // km/h
        accel: Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z), // g
    };
    samplesRef.current.push(sample);
    setRecords((prev) => [sample, ...prev]);
    if (samplesRef.current.length % SAVE_EVERY_N_SAMPLES === 0) persistTrip();
  }
 
  function stopRecording() {
    if (recordTimer.current) clearInterval(recordTimer.current);
    if (clockTimer.current) clearInterval(clockTimer.current);
    if (accelSub.current) accelSub.current.remove();
    if (posSub.current) posSub.current.remove();
    recordTimer.current = clockTimer.current = accelSub.current = posSub.current = null;
    posRef.current = null;
  }
 
  // UC-2 Start Trip
  async function startTrip() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Location permission needed',
        'Please allow location access in your phone settings to start a trip.',
        [{ text: 'Cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]
      );
      return; // trip is not started
    }
    setRecords([]);
    setElapsed(0);
    samplesRef.current = [];
    startedAt.current = new Date();
    persistTrip();
    setScreen('active'); // status: In progress
    Accelerometer.setUpdateInterval(1000);
    accelSub.current = Accelerometer.addListener((d) => (accelRef.current = d));
    clockTimer.current = setInterval(() => setElapsed((e) => e + 1), 1000);
    // Keep the latest GPS position in posRef; the timer below samples it every second.
    posSub.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: RECORD_INTERVAL_MS, distanceInterval: 0 },
      (pos) => (posRef.current = pos)
    );
    recordTimer.current = setInterval(recordOnce, RECORD_INTERVAL_MS);
  }
 
  // UC-3 End Trip
  async function stopTrip() {
    stopRecording();
    try {
      await lastSave.current; // let any write still running finish first
      // Keep the finished trip on the phone until it can be uploaded (US-11 / US-12).
      await finishCurrentTrip({
        startedAt: startedAt.current.toISOString(),
        endedAt: new Date().toISOString(),
        samples: samplesRef.current,
      });
    } catch (e) {
      console.warn('Could not save trip data on the phone', e);
    }
    setLastTrips((prev) => [
      { date: startedAt.current.toLocaleString(), duration: formatTime(elapsed), status: 'Completed' },
      ...prev,
    ]);
    setScreen('home');
    Alert.alert('Trip ended', 'The trip is saved.');
  }
 
  if (screen === 'active') {
    const latest = records[0];
    return (
      <View style={styles.screen}>
        <Text style={styles.status}>Trip status: In progress</Text>
        <View style={[styles.box, styles.map]}>
          <Text style={styles.boxLabel}>Live Map</Text>
          {/* shown rounded to 2 decimals (~1 km) so screenshots do not show an exact location */}
          {latest && <Text style={styles.boxSmall}>GPS {latest.lat.toFixed(2)}, {latest.lng.toFixed(2)}</Text>}
        </View>
        <View style={styles.row}>
          <View style={[styles.box, styles.tile]}>
            <Text style={styles.boxSmall}>Speed</Text>
            <Text style={styles.tileValue}>{latest ? latest.speed.toFixed(1) : '0.0'} km/h</Text>
          </View>
          <View style={[styles.box, styles.tile]}>
            <Text style={styles.boxSmall}>Time</Text>
            <Text style={styles.tileValue}>{formatTime(elapsed)}</Text>
          </View>
        </View>
        <Text style={styles.section}>Details ({records.length} records)</Text>
        <ScrollView style={{ flex: 1 }}>
          {records.slice(0, 50).map((r, i) => (
            <Text key={i} style={styles.detail}>
              {new Date(r.timestamp).toLocaleTimeString()}  ·  {r.speed.toFixed(1)} km/h  ·  {r.accel.toFixed(2)} g
            </Text>
          ))}
        </ScrollView>
        <Pressable style={styles.primary} onPress={stopTrip}>
          <Text style={styles.primaryText}>Stop Trip</Text>
        </Pressable>
      </View>
    );
  }
 
  return (
    <View style={styles.screen}>
      <Text style={styles.hello}>Hello, Driver</Text>
      <View style={[styles.box, styles.score]}>
        <Text style={styles.boxSmall}>Driver Score</Text>
        <Text style={styles.tileValue}>--</Text>
      </View>
      <View style={[styles.box, styles.vehicle]}>
        <Text style={styles.boxSmall}>Vehicle: not linked</Text>
      </View>
      <Pressable style={styles.primary} onPress={startTrip}>
        <Text style={styles.primaryText}>Start Trip</Text>
      </Pressable>
      <Text style={styles.section}>Last Trips</Text>
      {lastTrips.length === 0 && <Text style={styles.detail}>No trips yet</Text>}
      {lastTrips.map((t, i) => (
        <View key={i} style={styles.tripRow}>
          <Text style={styles.detail}>{t.date}</Text>
          <Text style={styles.detail}>{t.duration} · {t.status}</Text>
        </View>
      ))}
    </View>
  );
}
 
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff', paddingTop: 64, paddingHorizontal: 20, paddingBottom: 32 },
  hello: { fontSize: 24, fontWeight: '600', color: '#111', marginBottom: 16 },
  status: { fontSize: 14, color: '#2E7D32', fontWeight: '600', marginBottom: 12 },
  box: { backgroundColor: '#E5E7EB', borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  score: { height: 140, marginBottom: 14 },
  vehicle: { height: 50, alignItems: 'flex-start', paddingHorizontal: 14, marginBottom: 14 },
  map: { height: 220, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  tile: { flex: 1, height: 80 },
  boxLabel: { fontSize: 14, color: '#374151' },
  boxSmall: { fontSize: 13, color: '#374151' },
  tileValue: { fontSize: 22, fontWeight: '700', color: '#111', marginTop: 4 },
  primary: { backgroundColor: '#111', borderRadius: 6, paddingVertical: 16, alignItems: 'center', marginVertical: 12 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  section: { fontSize: 15, fontWeight: '600', color: '#111', marginTop: 8, marginBottom: 8 },
  detail: { fontSize: 13, color: '#374151', marginBottom: 6 },
  tripRow: { borderWidth: 1, borderColor: '#111', borderRadius: 6, padding: 12, marginBottom: 8 },
});
 
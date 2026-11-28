import { useEffect, useRef, useState } from 'react';
import { Link } from 'expo-router';
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
import { API_BASE_URL } from '../../config';
import { buildTripRecord } from '../../lib/tripRecord';
import { fetchLatestConsent, saveConsent } from '../../lib/consentApi';
import { createTrip, endTripOnServer } from '../../lib/tripApi';
import { useAuth } from '../../lib/AuthContext';
import { setTripInProgress } from '../../lib/tripState';
import VehicleLinkCard from '../../components/VehicleLinkCard';
 
const RECORD_INTERVAL_MS = 1000; // UC-1: record once per second
const GPS_LOST_AFTER_MS = 5000; // no new GPS fix for 5 seconds = signal lost
 
function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}
 
export default function DriverHome() {
  const { session } = useAuth(); // signed-in Driver; the token proves who they are to the server
  const [screen, setScreen] = useState('home'); // home | consent | active
  const [locationDenied, setLocationDenied] = useState(false); // phone location permission was refused
  const [records, setRecords] = useState([]);
  const [lastTrips, setLastTrips] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [gpsLost, setGpsLost] = useState(false);
  const [saving, setSaving] = useState(false); // End Trip is sending the data to the server
  const uploadInFlight = useRef(false); // synchronous guard before React updates the button
  const [saveError, setSaveError] = useState(null); // why the last save failed (Retry shown)
  const recordTimer = useRef(null);
  const clockTimer = useRef(null);
  const accelRef = useRef({ x: 0, y: 0, z: 0 });
  const accelSub = useRef(null);
  const startedAt = useRef(null);
  const posRef = useRef(null); // latest GPS position from watchPositionAsync
  const posSub = useRef(null);
  const finishedTrip = useRef(null); // last ended trip, ready for the upload (US-12)
  const tripId = useRef(null); // ID of the trip created on the server when Start Trip was tapped (AB#85)
  const recordsRef = useRef([]); // always the latest samples, even inside async handlers
  useEffect(() => {
    recordsRef.current = records;
  }, [records]);
 
  useEffect(() => () => stopRecording(), []);

  // When the Driver comes back from the phone settings, check the permission again
  // so the warning on the home screen disappears once location is allowed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status === 'granted') setLocationDenied(false);
    });
    return () => sub.remove();
  }, []);
 
  // Takes one sample from the latest GPS position and accelerometer reading.
  // A timer calls it once per second, so samples stay evenly spaced even if a GPS fix is slow.
  function recordOnce() {
    const pos = posRef.current;
    // GPS signal lost: no fix yet, or the last fix is too old. Skip this sample and
    // show a warning; recording resumes by itself when a new fix arrives.
    const lost = !pos || Date.now() - pos.timestamp > GPS_LOST_AFTER_MS;
    setGpsLost(lost);
    if (lost) return;
    const a = accelRef.current;
    setRecords((prev) => [
      {
        // Stored at full precision so the route can be drawn and the trip scored later.
        timestamp: new Date().toISOString(),
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speed: Math.max(0, (pos.coords.speed ?? 0) * 3.6), // km/h
        accel: Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z), // g
      },
      ...prev,
    ]);
  }
 
  function stopRecording() {
    if (recordTimer.current) clearInterval(recordTimer.current);
    if (clockTimer.current) clearInterval(clockTimer.current);
    if (accelSub.current) accelSub.current.remove();
    if (posSub.current) posSub.current.remove();
    recordTimer.current = clockTimer.current = accelSub.current = posSub.current = null;
    posRef.current = null;
  }
 
  // UC-2 Start Trip: check the Driver's saved consent first (UC-12), then start the trip.
  // Consent is read from the server before each trip, so a Decline is asked again next time.
  async function onStartTripPress() {
    const latest = await fetchLatestConsent(API_BASE_URL, session?.token);
    if (!latest.ok) {
      Alert.alert('Trip not started', latest.message);
      return;
    }
    if (latest.consentGiven !== true) {
      setScreen('consent');
      return;
    }
    startTrip();
  }

  // UC-12: the Driver allows data collection. The decision is saved on the server,
  // then the phone's location prompt opens.
  async function allowConsent() {
    const saved = await saveConsent(API_BASE_URL, session?.token, true);
    if (!saved.ok) {
      Alert.alert('Consent not saved', saved.message);
      return; // stay on the consent screen so the Driver can try again
    }
    setScreen('home');
    startTrip(); // requests location permission before recording
  }

  // UC-12: the Driver declines. The decision is saved and no trip starts.
  async function declineConsent() {
    const saved = await saveConsent(API_BASE_URL, session?.token, false);
    setScreen('home');
    Alert.alert(
      'Trip not started',
      saved.ok
        ? 'A trip can only be recorded after you allow data collection.'
        : `A trip can only be recorded after you allow data collection. (${saved.message})`
    );
  }

  async function startTrip() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      setLocationDenied(true); // Start Trip stays blocked until location is allowed
      Alert.alert(
        'Location permission needed',
        'Please allow location access in your phone settings to start a trip.',
        [{ text: 'Cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]
      );
      return; // trip is not started
    }
    setLocationDenied(false);
    // AB#85: create the trip on the server (status In progress + start time) and keep its ID.
    // If the server cannot create it, the trip does not start.
    const created = await createTrip(API_BASE_URL, session?.token);
    if (!created.ok) {
      Alert.alert('Trip not started', created.message);
      return;
    }
    tripId.current = created.tripId;
    setRecords([]);
    setElapsed(0);
    setGpsLost(false);
    setSaveError(null);
    finishedTrip.current = null;
    startedAt.current = created.startTime; // the server's start time, so app and database agree
    setScreen('active'); // status: In progress
    setTripInProgress(true); // the Log Out menu now warns instead of logging out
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
 
  // UC-3 End Trip (US-11)
  // 1. Stop recording and keep the end time and all samples.
  // 2. Send them to the server. Only when the server has saved them is the trip
  //    Completed (NFR-4); then the app shows "The trip is saved".
  // 3. If saving fails (no internet, server down), show the error and a Retry button.
  //    Samples stay in memory for Retry while this screen remains mounted.
  //    A lost response may mean the server already saved it; reuse the same trip ID.
  async function endTrip() {
    if (uploadInFlight.current) return;
    if (!finishedTrip.current) {
      stopRecording();
      finishedTrip.current = buildTripRecord({
        tripId: tripId.current,
        startTime: startedAt.current,
        endTime: new Date(), // UC-3: the end time is when End Trip is tapped
        samples: recordsRef.current,
      });
    }
    await saveFinishedTrip();
  }

  async function saveFinishedTrip() {
    const t = finishedTrip.current;
    if (!t || uploadInFlight.current) return;
    uploadInFlight.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await endTripOnServer(API_BASE_URL, session?.token, t.tripId, t.samples);
      if (!saved.ok) {
        setSaveError(saved.message);
        return;
      }
      setTripInProgress(false); // saved: the Log Out menu works normally again
      setLastTrips((prev) => [
        { date: startedAt.current.toLocaleString(), duration: formatTime(elapsed), status: saved.status },
        ...prev,
      ]);
      finishedTrip.current = null;
      setScreen('home');
      Alert.alert(
        'Trip ended',
        saved.status === 'Completed' ? 'The trip is saved.' : 'No data was recorded, so the trip was not saved.'
      );
    } catch {
      setSaveError('The trip could not be saved. Please try again.');
    } finally {
      uploadInFlight.current = false;
      setSaving(false);
    }
  }

  if (screen === 'consent') {
    return (
      <View style={styles.screen}>
        <Text style={styles.hello}>Before your first trip</Text>
        <Text style={styles.section}>What we collect</Text>
        <Text style={styles.consentText}>While a trip is in progress, the app records your GPS position, speed and acceleration.</Text>
        <Text style={styles.section}>Who can see it</Text>
        <Text style={styles.consentText}>Only you and the Parents you link to your account.</Text>
        <Text style={styles.section}>Why</Text>
        <Text style={styles.consentText}>The data is used to calculate your driving score. Nothing is recorded outside a trip.</Text>
        <View style={{ flex: 1 }} />
        <Pressable style={styles.primary} onPress={allowConsent}>
          <Text style={styles.primaryText}>Allow</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={declineConsent}>
          <Text style={styles.secondaryText}>Decline</Text>
        </Pressable>
      </View>
    );
  }

  if (screen === 'active') {
    const latest = records[0];
    return (
      <View style={styles.screen}>
        <Text style={styles.status}>Trip status: In progress</Text>
        {saveError && (
          <View style={styles.warningBox}>
            <Text style={styles.warningText}>{saveError} The trip is not saved yet.</Text>
          </View>
        )}
        {gpsLost && (
          <Text style={styles.warning}>GPS signal lost. Recording will resume when the signal returns.</Text>
        )}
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
        <Pressable style={[styles.primary, saving && { opacity: 0.55 }]} onPress={endTrip} disabled={saving}>
          <Text style={styles.primaryText}>{saving ? 'Saving…' : saveError ? 'Retry' : 'End Trip'}</Text>
        </Pressable>
      </View>
    );
  }
 
  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#fff' }} contentContainerStyle={styles.homeContent}>
      <Text style={styles.hello}>Hello, Driver</Text>
      <View style={[styles.box, styles.score]}>
        <Text style={styles.boxSmall}>Driver Score</Text>
        <Text style={styles.tileValue}>--</Text>
      </View>
      <VehicleLinkCard token={session?.token} />
      {locationDenied && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>Location access is off. Allow it in your phone settings to start a trip.</Text>
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={styles.warningLink}>Open Settings</Text>
          </Pressable>
        </View>
      )}
      <Pressable style={styles.primary} onPress={onStartTripPress}>
        <Text style={styles.primaryText}>Start Trip</Text>
      </Pressable>
      {/* UC-11: open the Driver's trip history */}
      <Link href="/driver/trips" asChild>
        <Pressable style={styles.secondary}>
          <Text style={styles.secondaryText}>Trip History</Text>
        </Pressable>
      </Link>
      <Text style={styles.section}>Last Trips</Text>
      {lastTrips.length === 0 && <Text style={styles.detail}>No trips yet</Text>}
      {lastTrips.map((t, i) => (
        <View key={i} style={styles.tripRow}>
          <Text style={styles.detail}>{t.date}</Text>
          <Text style={styles.detail}>{t.duration} · {t.status}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
 
const styles = StyleSheet.create({
  homeContent: { paddingTop: 64, paddingHorizontal: 20, paddingBottom: 32 },
  screen: { flex: 1, backgroundColor: '#fff', paddingTop: 64, paddingHorizontal: 20, paddingBottom: 32 },
  hello: { fontSize: 24, fontWeight: '600', color: '#111', marginBottom: 16 },
  status: { fontSize: 14, color: '#2E7D32', fontWeight: '600', marginBottom: 12 },
  warning: { fontSize: 14, color: '#B91C1C', fontWeight: '600', backgroundColor: '#FEE2E2', padding: 10, borderRadius: 6, marginBottom: 12 },
  box: { backgroundColor: '#E5E7EB', borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  score: { height: 140, marginBottom: 14 },
  map: { height: 220, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  tile: { flex: 1, height: 80 },
  boxLabel: { fontSize: 14, color: '#374151' },
  boxSmall: { fontSize: 13, color: '#374151' },
  tileValue: { fontSize: 22, fontWeight: '700', color: '#111', marginTop: 4 },
  primary: { backgroundColor: '#111', borderRadius: 6, paddingVertical: 16, alignItems: 'center', marginVertical: 12 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  warningBox: { backgroundColor: '#FEE2E2', borderRadius: 6, padding: 12, marginBottom: 4 },
  warningText: { fontSize: 14, color: '#B91C1C', marginBottom: 6 },
  warningLink: { fontSize: 14, color: '#B91C1C', fontWeight: '700', textDecorationLine: 'underline' },
  secondary: { borderWidth: 1, borderColor: '#111', borderRadius: 6, paddingVertical: 16, alignItems: 'center' },
  secondaryText: { color: '#111', fontSize: 16, fontWeight: '700' },
  consentText: { fontSize: 15, color: '#374151', lineHeight: 22, marginBottom: 8 },
  section: { fontSize: 15, fontWeight: '600', color: '#111', marginTop: 8, marginBottom: 8 },
  detail: { fontSize: 13, color: '#374151', marginBottom: 6 },
  tripRow: { borderWidth: 1, borderColor: '#111', borderRadius: 6, padding: 12, marginBottom: 8 },
});

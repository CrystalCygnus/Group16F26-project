import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
 
const RECORD_INTERVAL_MS = 20000; // UC-1: record every 20 seconds
 
export default function App() {
  const [status, setStatus] = useState('Not started'); // Not started | In progress | Completed
  const [records, setRecords] = useState([]);
  const timerRef = useRef(null);
  const accelRef = useRef({ x: 0, y: 0, z: 0 });
  const accelSubRef = useRef(null);
 
  useEffect(() => () => stopRecording(), []);
 
  async function recordOnce() {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const a = accelRef.current;
    const accel = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    setRecords((prev) => [
      {
        time: new Date().toLocaleTimeString(),
        lat: pos.coords.latitude.toFixed(5),
        lng: pos.coords.longitude.toFixed(5),
        speed: Math.max(0, (pos.coords.speed ?? 0) * 3.6).toFixed(1), // km/h
        accel: accel.toFixed(2), // g
      },
      ...prev,
    ]);
  }
 
  function stopRecording() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (accelSubRef.current) accelSubRef.current.remove();
    accelSubRef.current = null;
  }
 
  // UC-2 Start Trip
  async function startTrip() {
    const { status: perm } = await Location.requestForegroundPermissionsAsync();
    if (perm !== 'granted') {
      Alert.alert(
        'Location permission needed',
        'Please allow location access in your phone settings to start a trip.',
        [{ text: 'Cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]
      );
      return; // trip is not started
    }
    setRecords([]);
    setStatus('In progress');
    Accelerometer.setUpdateInterval(1000);
    accelSubRef.current = Accelerometer.addListener((data) => (accelRef.current = data));
    await recordOnce();
    timerRef.current = setInterval(recordOnce, RECORD_INTERVAL_MS);
  }
 
  // UC-3 End Trip
  function endTrip() {
    stopRecording();
    setStatus('Completed');
    Alert.alert('Trip ended', 'The trip is saved.');
  }
 
  const inProgress = status === 'In progress';
 
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Driver Safety App</Text>
      <Text style={styles.label}>Trip status</Text>
      <Text style={[styles.status, inProgress && styles.statusActive]}>{status}</Text>
 
      <Pressable
        style={[styles.button, inProgress ? styles.endButton : styles.startButton]}
        onPress={inProgress ? endTrip : startTrip}
      >
        <Text style={styles.buttonText}>{inProgress ? 'End Trip' : 'Start Trip'}</Text>
      </Pressable>
 
      <Text style={styles.label}>Recorded data ({records.length})</Text>
      {records.slice(0, 5).map((r, i) => (
        <Text key={i} style={styles.record}>
          {r.time}  |  {r.lat}, {r.lng}  |  {r.speed} km/h  |  {r.accel} g
        </Text>
      ))}
    </View>
  );
}
 
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', alignItems: 'center', paddingTop: 80, paddingHorizontal: 16 },
  title: { fontSize: 26, fontWeight: 'bold', color: '#1E2761', marginBottom: 32 },
  label: { fontSize: 14, color: '#666', marginTop: 16 },
  status: { fontSize: 28, fontWeight: '600', marginVertical: 8, color: '#333' },
  statusActive: { color: '#2E7D32' },
  button: { width: 220, paddingVertical: 20, borderRadius: 40, alignItems: 'center', marginVertical: 24 },
  startButton: { backgroundColor: '#1E2761' },
  endButton: { backgroundColor: '#C62828' },
  buttonText: { color: '#fff', fontSize: 22, fontWeight: 'bold' },
  record: { fontSize: 12, color: '#333', marginTop: 4 },
});
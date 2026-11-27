import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { API_BASE_URL } from '../config';
import { fetchTripDetails } from '../lib/tripApi';
import { useAuth } from '../lib/AuthContext';
import PrimaryButton from './PrimaryButton';
import { colors } from '../theme';

// UC-11 View Trip History, Flow 4-6 (Trip Details)
// 4. The Driver selects a trip in Trip History (this screen opens with its ID).
// 5. Show start and end time, distance, average and maximum speed, and the counts of
//    speeding, hard acceleration and hard braking events (plus the trip score).
// 6. The header's back button returns the Driver to the list.
//
// Shared by the Driver and the Parent (app/driver/trip/[tripId].js, app/parent/trip/[tripId].js). For a Parent
// the server answers only for a linked Driver's trip and adds the Driver's name, which is shown
// on its own line. The screen only ever reads, in both modes.

const timeOptions = { hour: '2-digit', minute: '2-digit' };
const show = (value, unit = '') => (value === null || value === undefined ? '--' : `${value}${unit}`);

function Row({ label, value }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

export default function TripDetailsView() {
  const { tripId } = useLocalSearchParams();
  const { session } = useAuth();
  const [trip, setTrip] = useState(null); // null while loading
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    setTrip(null);
    const result = await fetchTripDetails(API_BASE_URL, session?.token, tripId);
    if (result.ok) setTrip(result.trip);
    else setError(result.message);
  }, [session?.token, tripId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.error}>{error}</Text>
        <View style={styles.retry}>
          <PrimaryButton title="Retry" onPress={load} />
        </View>
      </View>
    );
  }

  if (trip === null) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Text style={[styles.date, trip.driverName ? styles.dateAboveDriver : null]}>{trip.startTime.toLocaleDateString()}</Text>
      {trip.driverName ? <Text style={styles.driver}>Driver: {trip.driverName}</Text> : null}
      <View style={styles.scoreBox}>
        <Text style={styles.scoreLabel}>Trip Score</Text>
        <Text style={styles.scoreValue}>{trip.score === null ? '--' : Math.round(trip.score)}</Text>
      </View>

      <Text style={styles.section}>Trip</Text>
      <Row label="Start time" value={trip.startTime.toLocaleTimeString([], timeOptions)} />
      <Row label="End time" value={trip.endTime.toLocaleTimeString([], timeOptions)} />
      <Row label="Distance" value={`${trip.distanceKm.toFixed(1)} km`} />
      <Row label="Average speed" value={show(trip.averageSpeedKmh, ' km/h')} />
      <Row label="Maximum speed" value={show(trip.maxSpeedKmh, ' km/h')} />

      <Text style={styles.section}>Events</Text>
      <Row label="Speeding" value={show(trip.speedingEvents)} />
      <Row label="Hard acceleration" value={show(trip.hardAccelerationEvents)} />
      <Row label="Hard braking" value={show(trip.hardBrakingEvents)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 20 },
  date: { fontSize: 22, fontWeight: '600', color: colors.ink, marginBottom: 14 },
  dateAboveDriver: { marginBottom: 6 },
  driver: { fontSize: 15, color: colors.text, marginBottom: 14 },
  scoreBox: { height: 110, backgroundColor: colors.box, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  scoreLabel: { fontSize: 13, color: colors.text },
  scoreValue: { fontSize: 32, fontWeight: '700', color: colors.ink, marginTop: 4 },
  section: { fontSize: 15, fontWeight: '600', color: colors.ink, marginTop: 16, marginBottom: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.box },
  label: { fontSize: 15, color: colors.text },
  value: { fontSize: 15, fontWeight: '600', color: colors.ink },
  error: { fontSize: 15, color: colors.error, textAlign: 'center', marginBottom: 8 },
  retry: { alignSelf: 'stretch' },
});

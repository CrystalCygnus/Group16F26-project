import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { API_BASE_URL } from '../../config';
import { fetchTripHistory } from '../../lib/tripApi';
import { useAuth } from '../../lib/AuthContext';
import PrimaryButton from '../../components/PrimaryButton';
import { colors } from '../../theme';

// UC-11 View Trip History (AB#52)
// Flow 2-3: ask the server for the Driver's completed trips and show each one with
// date, start time, duration, distance and trip score. Flow 6: the header's back
// button returns the Driver to the home screen.
// Exception: no completed trips -> "No trips recorded yet".
// If the list cannot be loaded, the error is shown with a Retry button.

function formatDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

function TripCard({ trip }) {
  const start = trip.startTime;
  // UC-11 Flow 4: selecting a trip opens its details.
  return (
    <Link href={{ pathname: '/driver/trip/[tripId]', params: { tripId: String(trip.tripId) } }} asChild>
      <Pressable style={styles.card}>
        <View style={{ flex: 1 }}>
          <Text style={styles.date}>{start.toLocaleDateString()}</Text>
          <Text style={styles.detail}>Started {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
          <Text style={styles.detail}>{formatDuration(trip.durationSeconds)} · {trip.distanceKm.toFixed(1)} km</Text>
        </View>
        <View style={styles.scoreBox}>
          <Text style={styles.scoreLabel}>Score</Text>
          <Text style={styles.scoreValue}>{trip.score === null ? '--' : Math.round(trip.score)}</Text>
        </View>
      </Pressable>
    </Link>
  );
}

export default function TripHistory() {
  const { session } = useAuth();
  const [trips, setTrips] = useState(null); // null while loading
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    setTrips(null);
    const result = await fetchTripHistory(API_BASE_URL, session?.token);
    if (result.ok) setTrips(result.trips);
    else setError(result.message);
  }, [session?.token]);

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

  if (trips === null) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  if (trips.length === 0) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.empty}>No trips recorded yet</Text>
      </View>
    );
  }

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      style={styles.screen}
      contentContainerStyle={styles.list}
      data={trips}
      keyExtractor={(t) => String(t.tripId)}
      renderItem={({ item }) => <TripCard trip={item} />}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  list: { padding: 20 },
  empty: { fontSize: 16, color: colors.muted },
  error: { fontSize: 15, color: colors.error, textAlign: 'center', marginBottom: 8 },
  retry: { alignSelf: 'stretch' },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.ink, borderRadius: 6, padding: 14, marginBottom: 10 },
  date: { fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 4 },
  detail: { fontSize: 13, color: colors.text, marginBottom: 2 },
  scoreBox: { width: 70, height: 60, backgroundColor: colors.box, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  scoreLabel: { fontSize: 12, color: colors.text },
  scoreValue: { fontSize: 22, fontWeight: '700', color: colors.ink },
});

import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { API_BASE_URL } from '../../config';
import { fetchTripHistory } from '../../lib/tripApi';
import { useAuth } from '../../lib/AuthContext';
import { colors } from '../../theme';

// UC-11 View Trip History (AB#52)
// Flow 2-3: ask the server for the Driver's completed trips and show each one with
// date, start time, duration, distance and trip score. Flow 6: the header's back
// button returns the Driver to the home screen.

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
  return (
    <View style={styles.card}>
      <View style={{ flex: 1 }}>
        <Text style={styles.date}>{start.toLocaleDateString()}</Text>
        <Text style={styles.detail}>Started {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
        <Text style={styles.detail}>{formatDuration(trip.durationSeconds)} · {trip.distanceKm.toFixed(1)} km</Text>
      </View>
      <View style={styles.scoreBox}>
        <Text style={styles.scoreLabel}>Score</Text>
        <Text style={styles.scoreValue}>{trip.score === null ? '--' : Math.round(trip.score)}</Text>
      </View>
    </View>
  );
}

export default function TripHistory() {
  const { session } = useAuth();
  const [trips, setTrips] = useState(null); // null while loading

  useEffect(() => {
    let active = true;
    fetchTripHistory(API_BASE_URL, session?.token).then((result) => {
      if (active) setTrips(result.ok ? result.trips : []);
    });
    return () => { active = false; };
  }, [session?.token]);

  if (trips === null) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  }

  return (
    <FlatList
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
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.ink, borderRadius: 6, padding: 14, marginBottom: 10 },
  date: { fontSize: 16, fontWeight: '600', color: colors.ink, marginBottom: 4 },
  detail: { fontSize: 13, color: colors.text, marginBottom: 2 },
  scoreBox: { width: 70, height: 60, backgroundColor: colors.box, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  scoreLabel: { fontSize: 12, color: colors.text },
  scoreValue: { fontSize: 22, fontWeight: '700', color: colors.ink },
});

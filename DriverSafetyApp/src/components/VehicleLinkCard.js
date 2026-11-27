import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { API_BASE_URL } from '../config';
import { fetchVehicles, linkVehicle } from '../lib/vehicleApi';

function vehicleLabel(vehicle) {
  return `${vehicle.plateNumber} · ${vehicle.year} ${vehicle.make} ${vehicle.model}`;
}

export default function VehicleLinkCard({ token }) {
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetchVehicles(API_BASE_URL, token).then((result) => {
      if (cancelled) return;
      if (result.ok) setVehicles(result.vehicles);
      else setError(result.message);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [token]);

  async function refresh() {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    const result = await fetchVehicles(API_BASE_URL, token);
    if (result.ok) setVehicles(result.vehicles);
    else setError(result.message);
    setLoading(false);
    busy.current = false;
  }

  async function onLink(vehicle) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    const result = await linkVehicle(API_BASE_URL, token, vehicle.vehicleId);
    if (result.ok) {
      // Reflect the committed association immediately, even if the next read fails.
      setVehicles((previous) => [
        { ...vehicle, linkId: result.link.linkId },
        ...previous.filter((item) => item.vehicleId !== vehicle.vehicleId),
      ]);
      setChoosing(false);
      setNotice('Vehicle linked. You can now start a trip.');
    } else {
      setError(result.message);
    }
    setSaving(false);
    busy.current = false;
  }

  const current = vehicles.find((vehicle) => vehicle.linkId != null);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Vehicle</Text>
      <Text>{loading ? 'Loading vehicles…' : current ? vehicleLabel(current) : 'No vehicle linked'}</Text>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={loading || saving}
        style={[styles.button, (loading || saving) && styles.disabled]}
        onPress={() => { setChoosing(!choosing); setNotice(''); }}>
        <Text style={styles.buttonText}>{saving ? 'Linking…' : choosing ? 'Cancel' : current ? 'Link Another Vehicle' : 'Link Vehicle'}</Text>
      </Pressable>
      {choosing && !loading && (
        <>
          <Text style={styles.help}>Choose a vehicle to link. Trips use your most recently linked vehicle.</Text>
          {vehicles.length === 0 && <Text style={styles.help}>No vehicles available. Ask your team to add a vehicle to the database, then refresh.</Text>}
          <ScrollView style={styles.list} nestedScrollEnabled>
            {vehicles.map((vehicle) => (
              <Pressable key={vehicle.vehicleId} accessibilityRole="button"
                accessibilityLabel={`Link ${vehicleLabel(vehicle)}`}
                disabled={saving || vehicle.linkId != null}
                onPress={() => onLink(vehicle)} style={styles.option}>
                <Text>{vehicleLabel(vehicle)}</Text>
                <Text style={styles.help}>{vehicle.linkId != null ? 'Already linked' : 'Tap to link'}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}
      <Pressable accessibilityRole="button" disabled={loading || saving} onPress={refresh} style={styles.refresh}>
        <Text>{loading ? 'Loading…' : 'Refresh vehicles'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#E5E7EB', borderRadius: 6, padding: 14, marginBottom: 14 },
  title: { fontSize: 15, fontWeight: '600', marginBottom: 6 },
  button: { backgroundColor: '#111', padding: 12, borderRadius: 6, alignItems: 'center', marginTop: 12 },
  buttonText: { color: '#fff', fontWeight: '700' },
  disabled: { opacity: 0.55 },
  list: { maxHeight: 220 },
  option: { backgroundColor: '#fff', borderRadius: 6, padding: 12, marginTop: 8 },
  help: { color: '#374151', fontSize: 13, marginTop: 6 },
  error: { color: '#B91C1C', marginTop: 8 },
  notice: { color: '#166534', marginTop: 8 },
  refresh: { alignItems: 'center', padding: 12, marginTop: 4 },
});

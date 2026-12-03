import Constants from 'expo-constants';
import { Platform } from 'react-native';

// In Expo Go, hostUri is the computer running Expo, e.g. "192.168.8.215:8081".
// The backend runs on the same computer, so reuse that IP with port 3000.
const expoHost = Constants.expoConfig?.hostUri?.split(':')[0];

const fallback = expoHost
  ? `http://${expoHost}:3000`
  : Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

// EXPO_PUBLIC_API_URL still wins if someone sets it.
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || fallback).replace(/\/+$/, '');
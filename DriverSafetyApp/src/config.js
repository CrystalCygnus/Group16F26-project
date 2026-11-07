import { Platform } from 'react-native';

// Set EXPO_PUBLIC_API_URL in DriverSafetyApp/.env to point at the backend (see .env.example).
// Fallbacks: the Android emulator reaches the host machine at 10.0.2.2; iOS simulator and
// web use localhost. A physical phone needs your computer's LAN address instead.
const fallback = Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || fallback).replace(/\/+$/, '');

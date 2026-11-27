import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Storage adapter for lib/session.js.
//
// iOS and Android: expo-secure-store (Keychain / Keystore-backed encrypted storage). The
// item is only readable while the device is unlocked and is not copied to other devices.
// Web: there is no secure storage, so the session is kept in memory only and ends when
// the page reloads. A token is deliberately never written to localStorage.
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const memory = new Map();
const webStorage = {
  async getItem(key) { return memory.get(key) ?? null; },
  async setItem(key, value) { memory.set(key, value); },
  async removeItem(key) { memory.delete(key); },
};

const nativeStorage = {
  getItem: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  removeItem: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};

export const secureStorage = Platform.OS === 'web' ? webStorage : nativeStorage;

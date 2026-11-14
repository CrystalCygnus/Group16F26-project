import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Dialog from './Dialog';
import { useAuth } from '../lib/AuthContext';
import { useLogOut } from '../lib/logout';
import { colors } from '../theme';

// The account menu: a "•••" button in the top-right corner of every signed-in screen.
// It is mounted once, by app/_layout.js, so it is also there on the Driver's active-trip
// screen. Right now its only item is Log Out, which asks for confirmation first.
export default function AccountMenu() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const logOut = useLogOut();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  function onLogOutPress() {
    setMenuOpen(false);
    setConfirmOpen(true);
  }

  async function onConfirm() {
    setConfirmOpen(false);
    await logOut();
  }

  return (
    <>
      {/* Tap anywhere outside the open menu to close it. */}
      {menuOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          style={StyleSheet.absoluteFill}
          onPress={() => setMenuOpen(false)}
        />
      ) : null}

      <View pointerEvents="box-none" style={[styles.anchor, { top: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account menu"
          accessibilityState={{ expanded: menuOpen }}
          onPress={() => setMenuOpen((open) => !open)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>•••</Text>
        </Pressable>

        {menuOpen ? (
          <View accessibilityRole="menu" style={styles.menu}>
            {user ? <Text numberOfLines={1} style={styles.menuHeader}>{user.fullName}</Text> : null}
            <Pressable accessibilityRole="menuitem" onPress={onLogOutPress} style={styles.item}>
              <Text style={styles.itemText}>Log Out</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <Dialog
        visible={confirmOpen}
        title="Log out?"
        message="You will need to log in again to use the app."
        actions={[
          { label: 'Cancel', onPress: () => setConfirmOpen(false) },
          { label: 'Log Out', destructive: true, onPress: onConfirm },
        ]}
        onRequestClose={() => setConfirmOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', right: 16, alignItems: 'flex-end' },
  button: { backgroundColor: colors.box, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.ink, letterSpacing: 1 },
  menu: {
    marginTop: 6, minWidth: 180, backgroundColor: colors.background, borderRadius: 6,
    borderWidth: 1, borderColor: colors.border, paddingVertical: 4,
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  menuHeader: { fontSize: 12, color: colors.muted, paddingHorizontal: 14, paddingVertical: 8, maxWidth: 240 },
  item: { paddingHorizontal: 14, paddingVertical: 12 },
  itemText: { fontSize: 15, fontWeight: '600', color: colors.error },
});

import 'react-native-gesture-handler';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Text from './src/components/AppText';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  getAuth,
  onAuthStateChanged,
  FirebaseAuthTypes,
  signOut,
} from '@react-native-firebase/auth';
import {
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  setDoc,
  serverTimestamp,
} from '@react-native-firebase/firestore';
import { WorkspaceContext } from './src/context/WorkspaceContext';
import { useWorkspaceSync } from './src/hooks/useWorkspaceSync';
import { resetRankAccess } from './src/screens/Fleet/session';
import { activateWorkspace, LEGACY_WORKSPACE } from './src/services/workspace';
import { ThemeProvider } from './src/theme/ThemeContext';
import { useTheme } from './src/hooks/useTheme';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';

import VehicleList from './src/screens/Vehicle/VehicleList';
import Vehicle_list_Screen from './src/screens/Vehicle/Vehicle_list_Screen';
import EditTrip from './src/screens/Vehicle/EditTrip';
import PartyListScreen from './src/screens/Party/PartyListScreen';
import PartyMonthScreen from './src/screens/Party/PartyMonthScreen';
import PartyList_Details_Screen from './src/screens/Party/PartyList_Details_Screen';
import TripEntryScreen from './src/screens/tripentry/TripEntryScreen';
import AddCustomer from './src/screens/Customer/AddCustomer';
import CustomerList from './src/screens/Customer/CustomerList';
import EditCustomer from './src/screens/Customer/EditCustomer';
import TripList from './src/screens/Vehicle/TripList';
import ArchiveScreen from './src/screens/ArchiveScreen';

const Stack = createNativeStackNavigator();
type Workspace = { id: string; displayName: string; email: string };
type Member = Workspace & { active: boolean; role: 'admin' | 'user' };

function AccessScreen({
  retry,
  failed,
}: {
  retry: () => void;
  failed: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        padding: 28,
        backgroundColor: colors.background,
      }}
    >
      <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>
        {failed ? 'Unable to check access' : 'Access is restricted'}
      </Text>
      <Text
        style={{
          marginTop: 12,
          fontSize: 16,
          lineHeight: 24,
          color: colors.textSecondary,
        }}
      >
        {failed
          ? 'Check your connection and try again.'
          : 'This account is not approved for TripTrack. Ask the project administrator to grant access.'}
      </Text>
      <Pressable
        onPress={retry}
        style={{
          marginTop: 28,
          padding: 16,
          borderRadius: 12,
          backgroundColor: colors.primary,
        }}
        accessibilityRole="button"
      >
        <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>
          Try again
        </Text>
      </Pressable>
      <Pressable
        onPress={() => signOut(getAuth())}
        style={{ marginTop: 12, padding: 16 }}
        accessibilityRole="button"
      >
        <Text
          style={{
            color: colors.primary,
            fontWeight: '700',
            textAlign: 'center',
          }}
        >
          Sign out
        </Text>
      </Pressable>
    </View>
  );
}

function AppSession() {
  const { colors, isDark, ready: themeReady } = useTheme();
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<FirebaseAuthTypes.User | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [access, setAccess] = useState<
    'checking' | 'allowed' | 'denied' | 'error' | 'signedOut'
  >('checking');
  const accessRequest = useRef(0);
  useWorkspaceSync(user?.uid, access === 'allowed' ? workspace?.id : null);
  const navigationTheme = useMemo(
    () => ({
      ...(isDark ? DarkTheme : DefaultTheme),
      colors: {
        ...(isDark ? DarkTheme : DefaultTheme).colors,
        primary: colors.primary,
        background: colors.background,
        card: colors.surface,
        text: colors.text,
        border: colors.border,
        notification: colors.danger,
      },
    }),
    [colors, isDark],
  );

  const checkAccess = useCallback(async (nextUser: FirebaseAuthTypes.User) => {
    const request = ++accessRequest.current;
    setAccess('checking');
    try {
      const reference = doc(getFirestore(), 'staff', nextUser.uid);
      const membership = await getDoc(reference);
      let profile = membership.data();
      if (!membership.exists()) {
        profile = {
          email: nextUser.email,
          displayName:
            nextUser.displayName || nextUser.email?.split('@')[0] || 'User',
          role: 'user',
          active: true,
          createdAt: serverTimestamp(),
        };
        await setDoc(reference, profile);
      }
      if (request === accessRequest.current) {
        const nextMember = { ...profile, id: nextUser.uid } as Member;
        setMember(nextMember);
        setWorkspace(nextMember);
        activateWorkspace(nextMember.active ? nextUser.uid : null);
        setAccess(nextMember.active === true ? 'allowed' : 'denied');
      }
    } catch {
      if (request === accessRequest.current) setAccess('error');
    }
  }, []);

  useEffect(() => {
    const pendingRequest = accessRequest;
    const unsubscribe = onAuthStateChanged(getAuth(), nextUser => {
      resetRankAccess();
      setUser(nextUser);
      if (nextUser) {
        void checkAccess(nextUser);
      } else {
        ++accessRequest.current;
        activateWorkspace(null);
        setMember(null);
        setWorkspace(null);
        setAccess('signedOut');
      }
      setInitializing(false);
    });
    return () => {
      pendingRequest.current++;
      unsubscribe();
    };
  }, [checkAccess]);

  // The role is maintained by the project owner. Drop previews and remove
  // admin-only navigation as soon as a live demotion or suspension arrives.
  const actor = user?.uid;
  const currentRole = member?.role;
  useEffect(() => {
    if (!actor || access !== 'allowed' || member?.id !== actor) return;
    let live = true;
    const revoke = (reason: 'denied' | 'error') => {
      resetRankAccess();
      activateWorkspace(null);
      setWorkspace(null);
      setMember(null);
      setAccess(reason);
    };
    const unsubscribe = onSnapshot(
      doc(getFirestore(), 'staff', actor),
      snapshot => {
        if (!live || getAuth().currentUser?.uid !== actor) return;
        const profile = snapshot.data();
        if (profile?.active !== true) {
          revoke('denied');
          return;
        }
        const role = profile.role === 'admin' ? 'admin' : 'user';
        if (role === currentRole) return;
        resetRankAccess();
        const updated = { ...profile, id: actor, role } as Member;
        activateWorkspace(actor);
        setMember(updated);
        setWorkspace(updated);
      },
      () => {
        if (live && getAuth().currentUser?.uid === actor) revoke('error');
      },
    );
    return () => {
      live = false;
      unsubscribe();
    };
  }, [access, actor, currentRole, member?.id]);

  const switchWorkspace = useCallback(
    (target: Workspace) => {
      if (!member || (member.role !== 'admin' && target.id !== member.id))
        return;
      if (target.id !== workspace?.id) resetRankAccess();
      activateWorkspace(target.id);
      setWorkspace(target);
    },
    [member, workspace?.id],
  );

  if (!themeReady || initializing || access === 'checking') {
    return (
      <GestureHandlerRootView
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            backgroundColor: colors.background,
          }}
        >
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </GestureHandlerRootView>
    );
  }

  if (user && access !== 'allowed') {
    return (
      <GestureHandlerRootView
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <AccessScreen
          failed={access === 'error'}
          retry={() => void checkAccess(user)}
        />
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <WorkspaceContext.Provider
        value={{
          user,
          member,
          workspace,
          switchWorkspace,
          isAdmin: member?.role === 'admin',
          readOnly: workspace?.id === LEGACY_WORKSPACE,
        }}
      >
        <NavigationContainer
          key={`${user?.uid || 'signed-out'}:${workspace?.id || ''}`}
          theme={navigationTheme}
        >
          <Stack.Navigator
            screenOptions={{
              headerShown: false,
              gestureEnabled: true,
              fullScreenGestureEnabled: true,
              animation: 'slide_from_right',
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            {user ? (
              <>
                <Stack.Screen name="Home" component={HomeScreen} />
                {member?.active === true &&
                  member.role === 'admin' &&
                  member.id === user.uid &&
                  workspace?.id === user.uid && (
                    <Stack.Screen
                      name="Fleet"
                      getComponent={() =>
                        require('./src/screens/Fleet/FleetScreen').default
                      }
                    />
                  )}
                <Stack.Screen name="TripEntry" component={TripEntryScreen} />
                <Stack.Screen name="VehicleList" component={VehicleList} />
                <Stack.Screen
                  name="VehicleDetails"
                  component={Vehicle_list_Screen}
                />
                <Stack.Screen name="PartyList" component={PartyListScreen} />
                <Stack.Screen name="PartyMonths" component={PartyMonthScreen} />
                <Stack.Screen
                  name="PartyDetails"
                  component={PartyList_Details_Screen}
                />
                <Stack.Screen name="TripList" component={TripList} />
                <Stack.Screen name="EditTrip" component={EditTrip} />
                <Stack.Screen name="AddCustomer" component={AddCustomer} />
                <Stack.Screen name="CustomerList" component={CustomerList} />
                <Stack.Screen name="EditCustomer" component={EditCustomer} />
                <Stack.Screen name="Archive" component={ArchiveScreen} />
              </>
            ) : (
              <Stack.Screen name="Login" component={LoginScreen} />
            )}
          </Stack.Navigator>
        </NavigationContainer>
      </WorkspaceContext.Provider>
    </GestureHandlerRootView>
  );
}

// Keep the provider mounted across authentication/access transitions so a saved
// dark theme is not replaced by the system default while it reloads.
function App() {
  return (
    <ThemeProvider>
      <AppSession />
    </ThemeProvider>
  );
}

export default App;

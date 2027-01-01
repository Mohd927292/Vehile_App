import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from './colors';

export const ThemeContext = createContext();

export const ThemeProvider = ({ children }) => {
  const systemTheme = useColorScheme();
  const [isDark, setIsDark] = useState(systemTheme === 'dark');
  const [ready, setReady] = useState(false);
  const current = useRef(isDark);
  const revision = useRef(0);
  const writing = useRef(Promise.resolve());

  useEffect(() => {
    let alive = true;
    const initialRevision = revision.current;
    const load = async () => {
      try {
        const saved = await AsyncStorage.getItem('theme');
        if (
          alive &&
          initialRevision === revision.current &&
          (saved === 'dark' || saved === 'light')
        ) {
          current.current = saved === 'dark';
          setIsDark(current.current);
        }
      } catch (error) {
        console.log('Theme load error:', error);
      } finally {
        if (alive) setReady(true);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, []);

  const toggleTheme = useCallback(() => {
    revision.current++;
    current.current = !current.current;
    const next = current.current;
    setIsDark(next);
    // Serialize preference writes so rapid toggles cannot restore an older value.
    writing.current = writing.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem('theme', next ? 'dark' : 'light'))
      .catch(error => console.log('Theme save error:', error));
    return writing.current;
  }, []);

  const theme = useMemo(
    () => ({
      colors: isDark ? colors.dark : colors.light,
      isDark,
      ready,
      toggleTheme,
    }),
    [isDark, ready, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
  );
};

import { useMemo } from 'react';
import { MD3DarkTheme, MD3LightTheme } from 'react-native-paper';
import { useTheme } from './useTheme';

// Paper's labels, icons and disabled controls must follow the app theme too.
export function usePaperTheme() {
  const { colors, isDark } = useTheme();
  return useMemo(() => {
    const base = isDark ? MD3DarkTheme : MD3LightTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.primary,
        onPrimary: '#ffffff',
        background: colors.background,
        surface: colors.surface,
        onSurface: colors.text,
        onSurfaceVariant: colors.textSecondary,
        outline: colors.border,
        error: colors.danger,
      },
    };
  }, [colors, isDark]);
}

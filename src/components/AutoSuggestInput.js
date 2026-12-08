import { TextInput, Text } from './AppPaper';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { Portal } from 'react-native-paper';
import { useDebounce } from '../hooks/useDebounce';
import { useTheme } from '../hooks/useTheme';

// All coordinates are measured in the window; the portal may start below a safe area.
export function suggestionPlacement(anchor, viewport, keyboardTop, count) {
  if (!anchor || !viewport || !count) return null;
  const bottom =
    Math.min(viewport.y + viewport.height, keyboardTop ?? Infinity) - 8;
  const top = viewport.y + 8;
  if (anchor.y >= bottom || anchor.y + anchor.height <= top) return null;
  const below = Math.max(0, bottom - anchor.y - anchor.height - 4);
  const above = Math.max(0, anchor.y - top - 4);
  const preferred = Math.min(240, count * 52);
  const useBelow = below >= Math.min(preferred, 144) || below >= above;
  const height = Math.min(preferred, useBelow ? below : above);
  if (height < 40) return null;
  const width = Math.min(anchor.width, viewport.width - 16);
  return {
    left: Math.max(
      8,
      Math.min(anchor.x - viewport.x, viewport.width - width - 8),
    ),
    top:
      (useBelow ? anchor.y + anchor.height + 4 : anchor.y - height - 4) -
      viewport.y,
    width,
    height,
  };
}

const suggestionLabel = item =>
  String(
    item.vehicleNo || item.name || item.label || item.driverName || '',
  ).toUpperCase();

const sameFrame = (a, b) =>
  a &&
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height;
const normalizedPrefix = text =>
  String(text || '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
const matchingSuggestions = (rows, text) => {
  const prefix = normalizedPrefix(text);
  if (!prefix) return [];
  const matching = rows.filter(item =>
    normalizedPrefix(suggestionLabel(item)).startsWith(prefix),
  );
  return matching.length === rows.length ? rows : matching;
};

const AutoSuggestInput = ({
  label,
  value,
  onChangeText,
  onSuggestionSelect,
  getSuggestions,
  placeholder,
  autoCapitalize = 'characters',
  style,
  onBlur,
  onFocus,
  theme,
  dismissSignal,
  ...props
}) => {
  const { colors } = useTheme();
  const window = useWindowDimensions();
  const [suggestions, setSuggestions] = useState([]);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const [viewport, setViewport] = useState(null);
  const [keyboardTop, setKeyboardTop] = useState(Keyboard.metrics()?.screenY);
  const input = useRef(null),
    anchorView = useRef(null),
    portalView = useRef(null);
  const active = useRef(false),
    request = useRef(0),
    blurTimer = useRef(null);
  const suppressValidation = useRef(false);
  const selected = useRef(false),
    lastSelectedValue = useRef(null),
    alive = useRef(true);
  const currentValue = useRef(value),
    fetchSuggestions = useRef(getSuggestions);
  currentValue.current = value;
  fetchSuggestions.current = getSuggestions;
  const debouncedValue = useDebounce(value, 180);

  const measure = useCallback(() => {
    if (!active.current) return;
    anchorView.current?.measureInWindow((x, y, width, height) => {
      if (alive.current && active.current) {
        const next = { x, y, width, height };
        setAnchor(current => (sameFrame(current, next) ? current : next));
      }
    });
    portalView.current?.measureInWindow((x, y, width, height) => {
      if (alive.current && active.current) {
        const next = { x, y, width, height };
        setViewport(current => (sameFrame(current, next) ? current : next));
      }
    });
  }, []);

  const close = useCallback(() => {
    active.current = false;
    request.current++;
    setFocused(false);
    setLoading(false);
    setSuggestions([]);
    setAnchor(null);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      active.current = false;
      // Request generation counter, not a native view ref.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      request.current++;
      clearTimeout(blurTimer.current);
    };
  }, []);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', event => {
      setKeyboardTop(event.endCoordinates.screenY);
      measure();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardTop(undefined);
      if (active.current) {
        suppressValidation.current = true;
        close();
        input.current?.blur();
      }
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [close, measure]);

  useEffect(() => {
    if (active.current) {
      suppressValidation.current = true;
      close();
      input.current?.blur();
    }
  }, [dismissSignal, close]);

  useEffect(() => {
    measure();
  }, [window.width, window.height, focused, measure]);

  useEffect(() => {
    const id = ++request.current;
    if (
      !focused ||
      !debouncedValue?.trim() ||
      debouncedValue === lastSelectedValue.current
    ) {
      setLoading(false);
      setSuggestions([]);
      return;
    }
    if (value !== debouncedValue) {
      // Keep matching choices visible during debounce instead of rebuilding the
      // portal on every key. Never retain choices from a different prefix.
      setSuggestions(rows => matchingSuggestions(rows, value));
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.resolve()
      .then(() => fetchSuggestions.current(debouncedValue))
      .then(results => {
        if (
          !alive.current ||
          !active.current ||
          id !== request.current ||
          currentValue.current !== debouncedValue
        )
          return;
        setSuggestions(Array.isArray(results) ? results : []);
        measure();
      })
      .catch(() => {
        if (alive.current && id === request.current) setSuggestions([]);
      })
      .finally(() => {
        if (alive.current && id === request.current) setLoading(false);
      });
    return () => {
      // Request generation counter, not a native view ref.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      request.current++;
    };
  }, [debouncedValue, value, focused, measure]);

  const handleSuggestionPress = suggestion => {
    selected.current = true;
    clearTimeout(blurTimer.current);
    lastSelectedValue.current = suggestionLabel(suggestion);
    close();
    onSuggestionSelect(
      Object.fromEntries(
        Object.entries(suggestion).map(([key, field]) => [
          key,
          ['vehicleNo', 'driverName', 'name', 'label'].includes(key) &&
          typeof field === 'string'
            ? field.toUpperCase()
            : field,
        ]),
      ),
    );
    input.current?.blur();
    Keyboard.dismiss();
  };
  const handleTextChange = text => {
    selected.current = false;
    lastSelectedValue.current = null;
    request.current++;
    setSuggestions(rows => matchingSuggestions(rows, text));
    setLoading(false);
    onChangeText(text);
  };
  const handleBlur = () => {
    close();
    clearTimeout(blurTimer.current);
    // A suggestion press can cause native blur before onPress. Let that tap settle
    // before destination validation, otherwise it validates the incomplete prefix.
    blurTimer.current = setTimeout(() => {
      if (alive.current && !selected.current && !suppressValidation.current)
        onBlur?.(currentValue.current);
    }, 120);
  };
  const placement = suggestionPlacement(
    anchor,
    viewport,
    keyboardTop,
    suggestions.length,
  );

  return (
    <View ref={anchorView} collapsable={false} style={style} onLayout={measure}>
      <TextInput
        {...props}
        ref={input}
        label={label}
        value={value}
        onChangeText={handleTextChange}
        placeholder={placeholder}
        autoCapitalize={autoCapitalize}
        mode="outlined"
        theme={
          theme || {
            colors: { onSurfaceVariant: colors.text, outline: colors.border },
          }
        }
        style={{ backgroundColor: colors.surface }}
        onFocus={event => {
          clearTimeout(blurTimer.current);
          selected.current = false;
          suppressValidation.current = false;
          active.current = true;
          setFocused(true);
          setKeyboardTop(Keyboard.metrics()?.screenY);
          measure();
          onFocus?.(event);
        }}
        onBlur={handleBlur}
      />
      {loading && focused && (
        <ActivityIndicator
          style={styles.loadingIndicator}
          size="small"
          color={colors.primary}
        />
      )}
      {focused && (
        <Portal>
          <View
            ref={portalView}
            collapsable={false}
            style={StyleSheet.absoluteFill}
            pointerEvents="box-none"
            onLayout={measure}
          >
            {placement && (
              <View
                style={[
                  styles.suggestionsList,
                  placement,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <FlatList
                  testID="suggestion-list"
                  accessibilityLabel={`${label} suggestions`}
                  data={suggestions}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${suggestionLabel(item)}`}
                      onPress={() => handleSuggestionPress(item)}
                      onPressIn={() => {
                        selected.current = true;
                      }}
                      activeOpacity={0.7}
                      style={[
                        styles.suggestionItem,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <Text
                        style={[styles.suggestionText, { color: colors.text }]}
                      >
                        {suggestionLabel(item)}
                      </Text>
                    </TouchableOpacity>
                  )}
                  keyExtractor={(item, index) =>
                    String(item.id ?? `${suggestionLabel(item)}:${index}`)
                  }
                  keyboardShouldPersistTaps="always"
                  keyboardDismissMode="none"
                  showsVerticalScrollIndicator
                  persistentScrollbar
                  nestedScrollEnabled
                  initialNumToRender={6}
                  maxToRenderPerBatch={6}
                  windowSize={3}
                  removeClippedSubviews={false}
                  style={styles.list}
                />
              </View>
            )}
          </View>
        </Portal>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  loadingIndicator: { position: 'absolute', right: 16, top: 18 },
  suggestionsList: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  },
  list: { flex: 1 },
  suggestionItem: {
    minHeight: 52,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  suggestionText: { fontSize: 16, lineHeight: 23 },
});

export default AutoSuggestInput;

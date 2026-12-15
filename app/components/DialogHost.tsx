/**
 * DoItAll's pop-up, in place of Android's default alert. Mounted once at the root, it takes
 * over Alert.alert, so every existing alert in the app (and in libraries) shows in the app's
 * own style: a rounded card with an icon, title, message and full-width buttons. Cancel and
 * destructive buttons are styled as such; three or more buttons stack.
 */
import { useEffect, useState } from 'react';
import { Alert, AlertButton, AlertOptions, BackHandler, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { useTheme } from '../constants/theme';
import { tint } from './CircleTool';
import { Icon } from './Icon';

type Dialog = { id: number; title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };

let seq = 0;
/**
 * Hosts on screen, newest last. The app can mount a second host before the first one goes away
 * (seen at start-up); each host removes only itself, so dialogs always reach a live one.
 */
const hosts: ((d: Dialog) => void)[] = [];
const pending: Dialog[] = [];

/** Shows a dialog (same arguments as Alert.alert). */
export function showDialog(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
  const d: Dialog = { id: ++seq, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options };
  const host = hosts[hosts.length - 1];
  if (host) host(d);
  else pending.push(d);
}

// Every Alert.alert in the app shows this dialog, from the moment this file loads (dialogs asked
// for before the host is on screen wait in `pending`).
Alert.alert = showDialog as typeof Alert.alert;

/** The icon and colour a dialog gets, from what it says. */
function lookOf(d: Dialog, isDark: boolean): { icon: React.ComponentProps<typeof Icon>['name']; color: string } {
  const text = `${d.title} ${d.message ?? ''}`.toLowerCase();
  if (d.buttons.some((b) => b.style === 'destructive')) return { icon: 'delete-outline', color: '#e11d48' };
  if (/fail|error|could not|couldn’t|can’t|cannot|not supported|went wrong|unavailable|denied/.test(text)) return { icon: 'error-outline', color: '#ea580c' };
  if (/allow|permission|settings/.test(text)) return { icon: 'lock-open', color: '#0891b2' };
  if (/saved|done|ready|complete|success|is on|updated/.test(text)) return { icon: 'check-circle-outline', color: '#16a34a' };
  return { icon: 'info-outline', color: isDark ? '#60a5fa' : '#2563eb' };
}

export function DialogHost() {
  const { isDark } = useTheme();
  const [queue, setQueue] = useState<Dialog[]>([]);

  useEffect(() => {
    const host = (d: Dialog) => setQueue((q) => [...q, d]);
    hosts.push(host);
    if (pending.length) setQueue((q) => [...q, ...pending.splice(0)]);
    Alert.alert = showDialog as typeof Alert.alert;
    return () => {
      const i = hosts.indexOf(host);
      if (i >= 0) hosts.splice(i, 1);
    };
  }, []);

  const d = queue[0];
  const close = (b?: AlertButton) => {
    setQueue((q) => q.slice(1));
    // After the dialog closes, so a new dialog or screen opened by the button shows cleanly.
    if (b?.onPress) setTimeout(() => b.onPress?.(), 10);
  };

  // Back button: like tapping Cancel (or outside, when the dialog allows it).
  useEffect(() => {
    if (!d) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const cancel = d.buttons.find((b) => b.style === 'cancel');
      if (cancel) close(cancel);
      else if (d.buttons.length === 1) close(d.buttons[0]);
      else if (d.options?.cancelable) close();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  if (!d) return null;
  const look = lookOf(d, isDark);
  const cancels = d.buttons.filter((b) => b.style === 'cancel');
  const actions = d.buttons.filter((b) => b.style !== 'cancel');
  const stacked = d.buttons.length > 2 || d.buttons.some((b) => (b.text ?? '').length > 14);
  // Side by side: Cancel on the left, the action (filled) on the right. Stacked (a choice of
  // several): the choices in order, all alike, and Cancel last.
  const ordered = stacked ? [...actions, ...cancels] : [...cancels, ...actions];

  const button = (b: AlertButton, i: number) => {
    const destructive = b.style === 'destructive';
    const cancel = b.style === 'cancel';
    const primary = !stacked && !cancel && i === ordered.length - 1;
    const neutral = isDark ? 'rgba(255,255,255,0.08)' : '#f1f3f6';
    const bg = destructive ? (stacked ? tint('#e11d48', 0.1) : '#e11d48') : primary ? '#2563eb' : stacked && cancel ? 'transparent' : neutral;
    const fg = destructive ? (stacked ? '#e11d48' : '#ffffff') : primary ? '#ffffff' : isDark ? '#e2e8f0' : '#0f172a';
    return (
      <Pressable
        key={`${b.text}-${i}`}
        onPress={() => close(b)}
        accessibilityRole="button"
        className="h-12 items-center justify-center rounded-full px-4 active:opacity-80"
        style={[{ backgroundColor: bg }, stacked ? null : { flex: 1 }]}
      >
        <Text className="font-inter-semibold text-[15px]" style={{ color: fg }} numberOfLines={1}>
          {b.text ?? 'OK'}
        </Text>
      </Pressable>
    );
  };

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => {}}>
      <Pressable
        className="flex-1 items-center justify-center px-7"
        style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(15,23,42,0.4)' }}
        onPress={() => (d.options?.cancelable ? close(d.buttons.find((b) => b.style === 'cancel')) : undefined)}
        accessible={false}
      >
        <Animated.View entering={FadeIn.duration(140)} style={{ width: '100%', maxWidth: 360 }}>
          <Animated.View
            key={d.id}
            entering={ZoomIn.duration(200)}
            className="w-full rounded-[28px] bg-surface-container-lowest px-6 pb-5 pt-6"
            style={{ elevation: 16, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 28, shadowOffset: { width: 0, height: 12 } }}
            onStartShouldSetResponder={() => true}
          >
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: tint(look.color, 0.12) }}>
              <Icon name={look.icon} size={25} dim={false} color={look.color} />
            </View>
            <Text accessibilityRole="header" className="font-inter-bold text-[19px] leading-[25px] text-on-surface">
              {d.title}
            </Text>
            {d.message ? (
              <ScrollView style={{ maxHeight: 320 }} className="mt-2">
                <Text className="font-inter text-[15px] leading-[22px] text-on-surface-variant">{d.message}</Text>
              </ScrollView>
            ) : null}
            <View className="mt-6" style={stacked ? { gap: 8 } : { gap: 10, flexDirection: 'row' }}>
              {ordered.map(button)}
            </View>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

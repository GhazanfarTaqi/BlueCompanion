import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Animated, Easing, KeyboardAvoidingView,
  Platform, ActivityIndicator, SafeAreaView, StatusBar,
  Alert,
} from 'react-native';
import { router } from 'expo-router';
import { useRobot } from '../context/RobotContext';
import { makeHealthUrl } from '../config';

// ─── Design Tokens ────────────────────────────────────────────────────────────
const C = {
  bgPrimary:    '#09111A',
  bgSurface:    '#0D1B28',
  bgCard:       '#112236',
  accent:       '#00BFFF',
  borderSubtle: 'rgba(0,191,255,0.20)',
  borderStrong: 'rgba(0,191,255,0.55)',
  textPrimary:  '#E0F4FF',
  textMuted:    '#6B9BB8',
  green:        '#00E5A0',
  red:          '#FF4B4B',
  amber:        '#FFB340',
};

// ─── Animated scan line ───────────────────────────────────────────────────────
const ScanLine: React.FC = () => {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.timing(anim, {
        toValue:        1,
        duration:       2000,
        useNativeDriver: true,
        easing:         Easing.linear,
      })
    ).start();
  }, [anim]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-2, 300] });
  return <Animated.View style={[styles.scanLine, { transform: [{ translateY }] }]} />;
};

// ─── Pulsing dot ──────────────────────────────────────────────────────────────
const PulsingDot: React.FC<{ color: string }> = ({ color }) => {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.2, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1,   duration: 700, useNativeDriver: true }),
      ])
    ).start();
  }, [opacity]);
  return <Animated.View style={[styles.dot, { backgroundColor: color, opacity }]} />;
};

// ─────────────────────────────────────────────────────────────────────────────
// Ping helper
// AbortSignal.timeout() is NOT supported in React Native — use a manual
// AbortController + setTimeout instead
// ─────────────────────────────────────────────────────────────────────────────
async function pingServer(ip: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const controller = new AbortController();
  const timeoutId  = setTimeout(() => controller.abort(), 4000);   // 4 s timeout
  const t0         = Date.now();

  try {
    const res = await fetch(makeHealthUrl(ip), {
      method: 'GET',
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      return { ok: false, ms: 0, error: `Server returned HTTP ${res.status}` };
    }

    // Try to parse — confirms it's actually our server
    const json = await res.json();
    if (json.status !== 'ok') {
      return { ok: false, ms: 0, error: 'Unexpected server response' };
    }

    return { ok: true, ms: Date.now() - t0 };

  } catch (e: any) {
    clearTimeout(timeoutId);
    if (e?.name === 'AbortError') {
      return { ok: false, ms: 0, error: 'Timed out — server not reachable' };
    }
    return { ok: false, ms: 0, error: e?.message ?? 'Network error' };
  }
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function ConnectScreen() {
  const { serverIp, saveIp, connect } = useRobot();

  const [inputIp,    setInputIp]    = useState(serverIp);
  const [checking,   setChecking]   = useState(false);
  const [pingState,  setPingState]  = useState<'idle' | 'ok' | 'fail'>('idle');
  const [pingMsg,    setPingMsg]    = useState('Enter server IP to connect');
  const inputRef = useRef<TextInput>(null);

  // Keep input in sync with saved IP on mount
  useEffect(() => { setInputIp(serverIp); }, [serverIp]);

  // ── Ping only (no navigate) ────────────────────────────────────────────────
  const handlePing = async () => {
    const ip = inputIp.trim();
    if (!ip) return;
    setChecking(true);
    setPingState('idle');
    setPingMsg('Pinging server...');

    const result = await pingServer(ip);
    setChecking(false);

    if (result.ok) {
      setPingState('ok');
      setPingMsg(`Reachable — ${result.ms}ms`);
    } else {
      setPingState('fail');
      setPingMsg(result.error ?? 'Not reachable');
    }
  };

  // ── Connect (ping then navigate) ───────────────────────────────────────────
  const handleConnect = async () => {
    const ip = inputIp.trim();
    if (!ip) {
      Alert.alert('Missing IP', 'Please enter the server IP address.');
      return;
    }

    // Basic IP / hostname validation
    const ipRegex   = /^(\d{1,3}\.){3}\d{1,3}$/;
    const hostRegex = /^[a-zA-Z0-9.-]+$/;
    if (!ipRegex.test(ip) && !hostRegex.test(ip)) {
      Alert.alert('Invalid IP', 'Enter a valid IP address e.g. 192.168.1.2');
      return;
    }

    setChecking(true);
    setPingState('idle');
    setPingMsg('Checking server...');

    const result = await pingServer(ip);

    if (!result.ok) {
      setChecking(false);
      setPingState('fail');
      setPingMsg(result.error ?? 'Not reachable');

      Alert.alert(
        'Server Not Found',
        `Could not reach http://${ip}:8000/health\n\n` +
        `• Make sure the server is running\n` +
        `• Both devices must be on the same Wi-Fi\n` +
        `• Error: ${result.error}`,
        [{ text: 'OK' }]
      );
      return;
    }

    // Server reachable — save IP, connect WebSocket, navigate
    setPingState('ok');
    setPingMsg(`Connected — ${result.ms}ms`);
    await saveIp(ip);
    connect(ip);
    setChecking(false);
    router.replace('/');
  };

  const dotColor =
    pingState === 'ok'   ? C.green :
    pingState === 'fail' ? C.red   : C.textMuted;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={C.bgSurface} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.container}>

          {/* ── Logo ── */}
          <View style={styles.logoBlock}>
            <View style={styles.logoBox}>
              <ScanLine />
              <Text style={styles.logoText}>BLUE</Text>
              <Text style={styles.logoSub}>COMPANION V2.1</Text>
            </View>
            <Text style={styles.tagline}>ROBOT CONTROL SYSTEM</Text>
          </View>

          {/* ── Connection Card ── */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>SERVER CONNECTION</Text>

            {/* IP Input */}
            <Text style={styles.inputLabel}>ROBOT IP ADDRESS</Text>
            <View style={styles.inputRow}>
              <TextInput
                ref={inputRef}
                style={styles.input}
                value={inputIp}
                onChangeText={(t) => {
                  setInputIp(t);
                  setPingState('idle');
                  setPingMsg('Enter server IP to connect');
                }}
                placeholder="192.168.1.2"
                placeholderTextColor={C.textMuted}
                keyboardType="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="go"
                onSubmitEditing={handleConnect}
                selectionColor={C.accent}
                editable={!checking}
              />
              <TouchableOpacity
                style={[styles.pingBtn, checking && { opacity: 0.5 }]}
                onPress={handlePing}
                activeOpacity={0.7}
                disabled={checking}
              >
                <Text style={styles.pingBtnText}>PING</Text>
              </TouchableOpacity>
            </View>

            {/* Status row */}
            <View style={styles.statusRow}>
              {checking
                ? <ActivityIndicator size="small" color={C.accent} style={{ marginRight: 6 }} />
                : <PulsingDot color={dotColor} />
              }
              <Text style={[styles.statusText, { color: dotColor }]}>{pingMsg}</Text>
            </View>

            {/* Port info chips */}
            <View style={styles.portRow}>
              <View style={styles.portChip}>
                <Text style={styles.portLabel}>WS</Text>
                <Text style={styles.portValue}>:8000/ws/robot</Text>
              </View>
              <View style={styles.portChip}>
                <Text style={styles.portLabel}>CAM</Text>
                <Text style={styles.portValue}>:8000/frame</Text>
              </View>
              <View style={styles.portChip}>
                <Text style={styles.portLabel}>API</Text>
                <Text style={styles.portValue}>:8000/health</Text>
              </View>
            </View>

            {/* Connect button */}
            <TouchableOpacity
              style={[styles.connectBtn, checking && styles.connectBtnDisabled]}
              onPress={handleConnect}
              activeOpacity={0.8}
              disabled={checking}
            >
              {checking
                ? <ActivityIndicator color={C.bgPrimary} />
                : <Text style={styles.connectBtnText}>⚡  CONNECT TO BLUE</Text>
              }
            </TouchableOpacity>
          </View>

          {/* ── Last used IP hint ── */}
          {serverIp && serverIp !== inputIp && (
            <TouchableOpacity
              style={styles.savedHint}
              onPress={() => {
                setInputIp(serverIp);
                setPingState('idle');
                setPingMsg('Enter server IP to connect');
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.savedHintText}>
                Last used: <Text style={{ color: C.accent }}>{serverIp}</Text>
              </Text>
            </TouchableOpacity>
          )}

          {/* ── Tips ── */}
          <View style={styles.tips}>
            <Text style={styles.tipTitle}>HOW TO FIND YOUR IP</Text>
            <Text style={styles.tipText}>
              Windows: <Text style={styles.tipCode}>ipconfig</Text>
              {'  '}→{'  '}IPv4 Address
            </Text>
            <Text style={styles.tipText}>
              Pi / Linux: <Text style={styles.tipCode}>hostname -I</Text>
            </Text>
            <Text style={styles.tipText}>
              Both devices must be on the same Wi-Fi
            </Text>
          </View>

        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safeArea:           { flex: 1, backgroundColor: C.bgPrimary },
  flex:               { flex: 1 },
  container:          { flex: 1, paddingHorizontal: 20, justifyContent: 'center', gap: 20 },

  // Logo
  logoBlock:          { alignItems: 'center', gap: 8 },
  logoBox:            { borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 12, paddingHorizontal: 32, paddingVertical: 18, backgroundColor: C.bgCard, overflow: 'hidden', alignItems: 'center', position: 'relative', width: '100%' },
  scanLine:           { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(0,191,255,0.3)' },
  logoText:           { fontFamily: 'ShareTechMono-Regular', fontSize: 42, letterSpacing: 12, color: C.accent },
  logoSub:            { fontFamily: 'ShareTechMono-Regular', fontSize: 11, letterSpacing: 3, color: C.textMuted, marginTop: 2 },
  tagline:            { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 3, color: C.textMuted },

  // Card
  card:               { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 12, padding: 20, gap: 12 },
  cardTitle:          { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 2.5, color: C.textMuted, marginBottom: 4 },

  // Input
  inputLabel:         { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 1.5, color: C.textMuted },
  inputRow:           { flexDirection: 'row', gap: 8 },
  input:              { flex: 1, backgroundColor: C.bgSurface, borderWidth: 1.5, borderColor: C.borderStrong, borderRadius: 8, color: C.accent, fontFamily: 'ShareTechMono-Regular', fontSize: 16, paddingHorizontal: 14, paddingVertical: 12, letterSpacing: 1 },
  pingBtn:            { backgroundColor: C.bgSurface, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 8, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  pingBtnText:        { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.accent, letterSpacing: 1 },

  // Status
  statusRow:          { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 },
  dot:                { width: 8, height: 8, borderRadius: 4 },
  statusText:         { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1, flex: 1 },

  // Port chips
  portRow:            { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  portChip:           { flexDirection: 'row', gap: 4, backgroundColor: C.bgSurface, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  portLabel:          { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: C.accent, letterSpacing: 1 },
  portValue:          { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: C.textMuted },

  // Connect button
  connectBtn:         { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  connectBtnDisabled: { opacity: 0.6 },
  connectBtnText:     { fontFamily: 'ShareTechMono-Regular', fontSize: 13, letterSpacing: 2, color: C.bgPrimary, fontWeight: '700' },

  // Saved hint
  savedHint:          { alignItems: 'center' },
  savedHintText:      { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, letterSpacing: 1 },

  // Tips
  tips:               { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 10, padding: 14, gap: 6 },
  tipTitle:           { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 2, color: C.textMuted, marginBottom: 2 },
  tipText:            { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, lineHeight: 18 },
  tipCode:            { color: C.accent },
});
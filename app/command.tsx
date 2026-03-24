import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, TouchableWithoutFeedback,
  StyleSheet, Animated, Easing, Dimensions,
  SafeAreaView, StatusBar, Image,
} from 'react-native';
import { router } from 'expo-router';
import { useRobotSocket } from '../hooks/useRobotSocket';
import { WS_URL, SERVER_IP } from '../config';

const { width: SCREEN_W } = Dimensions.get('window');

// ─── Design Tokens ────────────────────────────────────────────────────────────
const C = {
  bgPrimary:    '#09111A',
  bgSurface:    '#0D1B28',
  bgCard:       '#112236',
  accent:       '#00BFFF',
  borderSubtle: 'rgba(0,191,255,0.20)',
  borderStrong: 'rgba(0,191,255,0.45)',
  textPrimary:  '#E0F4FF',
  textMuted:    '#6B9BB8',
  green:        '#00E5A0',
  red:          '#FF4B4B',
  amber:        '#FFB340',
};

type DPadDir = 'FWD' | 'BACK' | 'LEFT' | 'RIGHT' | 'STOP';
type NavTab  = 'telemetry' | 'command' | 'navigator';

// ─────────────────────────────────────────────────────────────────────────────
// Fast base64 encoder — converts ArrayBuffer directly to base64 string
// without going through FileReader (which is async and causes frame drops)
// ─────────────────────────────────────────────────────────────────────────────
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes  = new Uint8Array(buffer);
  const CHUNK  = 8192;
  let   binary = '';
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// ─────────────────────────────────────────────────────────────────────────────
// MJPEG STREAM COMPONENT
//
// Strategy:
//   1. Fetch each JPEG frame as ArrayBuffer (faster than blob/FileReader)
//   2. Convert to base64 synchronously using arrayBufferToBase64
//   3. Double-buffer: only update state when a full frame is ready,
//      never show a partial frame
//   4. requestAnimationFrame pacing: schedule next fetch only after
//      the current frame has been painted — prevents queue buildup
//   5. Reduce JPEG quality on server to 60% to cut bandwidth ~40%
// ─────────────────────────────────────────────────────────────────────────────
const MJPEGStream: React.FC<{ connected: boolean }> = ({ connected }) => {
  const [frame,    setFrame]    = useState<string | null>(null);
  const [streamOk, setStreamOk] = useState(false);
  const [fps,      setFps]      = useState(0);

  const activeRef    = useRef(false);
  const frameCount   = useRef(0);
  const lastFpsTime  = useRef(Date.now());
  const fetchingRef  = useRef(false);     // prevent overlapping fetches

  const VIDEO_H  = (SCREEN_W - 24) * (10 / 16);
  const FRAME_URL = `http://${SERVER_IP}:8000/frame`;

  const fetchFrame = useCallback(async () => {
    if (!activeRef.current || fetchingRef.current) return;
    fetchingRef.current = true;

    try {
      const res = await fetch(FRAME_URL, {
        cache:   'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store' },
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      // ArrayBuffer is ~3x faster than blob+FileReader
      const buffer = await res.arrayBuffer();
      const b64    = arrayBufferToBase64(buffer);
      const uri    = `data:image/jpeg;base64,${b64}`;

      if (activeRef.current) {
        setFrame(uri);
        setStreamOk(true);

        // FPS tracking
        frameCount.current += 1;
        const now     = Date.now();
        const elapsed = now - lastFpsTime.current;
        if (elapsed >= 1000) {
          setFps(Math.round((frameCount.current * 1000) / elapsed));
          frameCount.current  = 0;
          lastFpsTime.current = now;
        }
      }
    } catch {
      if (activeRef.current) {
        setStreamOk(false);
        // Brief back-off on error
        await new Promise(r => setTimeout(r, 300));
      }
    } finally {
      fetchingRef.current = false;
      // Schedule next frame immediately — no fixed interval timer,
      // this naturally self-throttles to the server's response speed
      if (activeRef.current) {
        requestAnimationFrame(() => fetchFrame());
      }
    }
  }, [FRAME_URL]);

  useEffect(() => {
    if (!connected) {
      activeRef.current   = false;
      fetchingRef.current = false;
      setStreamOk(false);
      setFrame(null);
      return;
    }

    activeRef.current = true;
    fetchFrame();

    return () => {
      activeRef.current   = false;
      fetchingRef.current = false;
    };
  }, [connected, fetchFrame]);

  return (
    <View style={[styles.videoPanel, { height: VIDEO_H }]}>

      {frame ? (
        <Image
          source={{ uri: frame }}
          style={styles.videoImage}
          resizeMode="cover"
          fadeDuration={0}
        />
      ) : (
        <View style={styles.noSignal}>
          <Text style={styles.noSignalIcon}>📷</Text>
          <Text style={styles.noSignalText}>
            {connected ? 'CONNECTING TO CAMERA...' : 'NO SIGNAL'}
          </Text>
          <Text style={styles.noSignalSub}>{FRAME_URL}</Text>
        </View>
      )}

      {/* Badges */}
      <View style={[
        styles.badge, styles.badgeLive,
        { backgroundColor: streamOk ? 'rgba(255,75,75,0.85)' : 'rgba(80,80,80,0.7)' },
      ]}>
        <Text style={styles.badgeText}>{streamOk ? '● LIVE' : '○ OFFLINE'}</Text>
      </View>

      <View style={[styles.badge, styles.badgeFps]}>
        <Text style={[styles.badgeText, { color: C.accent }]}>
          {streamOk ? `${fps} FPS` : '— FPS'}
        </Text>
      </View>

      <View style={[styles.badge, styles.badgePing]}>
        <Text style={[styles.badgeText, { color: connected ? C.green : C.textMuted }]}>
          {connected ? 'WS ✓' : 'WS ✗'}
        </Text>
      </View>

    </View>
  );
};

// ─── D-Pad Button ─────────────────────────────────────────────────────────────
const DPadButton: React.FC<{
  label: string; command: DPadDir; isStop?: boolean;
  onPress: (cmd: DPadDir) => void;
}> = ({ label, command, isStop, onPress }) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.85, duration: 70,  useNativeDriver: true, easing: Easing.out(Easing.ease) }),
      Animated.timing(scale, { toValue: 1,    duration: 100, useNativeDriver: true }),
    ]).start();
    onPress(command);
  };

  return (
    <TouchableWithoutFeedback onPress={handlePress}>
      <Animated.View style={[
        styles.dpadBtn,
        isStop && styles.dpadBtnStop,
        { transform: [{ scale }] },
      ]}>
        <Text style={[styles.dpadLabel, isStop && styles.dpadLabelStop]}>{label}</Text>
      </Animated.View>
    </TouchableWithoutFeedback>
  );
};

// ─── Push-to-Talk ─────────────────────────────────────────────────────────────
const PTTButton: React.FC<{ onSend: (text: string) => void }> = ({ onSend }) => {
  const [pressed, setPressed] = useState(false);
  const bg = useRef(new Animated.Value(0)).current;

  const handlePressIn = () => {
    setPressed(true);
    Animated.timing(bg, { toValue: 1, duration: 100, useNativeDriver: false }).start();
  };

  const handlePressOut = () => {
    setPressed(false);
    Animated.timing(bg, { toValue: 0, duration: 150, useNativeDriver: false }).start();
    onSend('blue go to my desk');
  };

  const bgColor = bg.interpolate({
    inputRange:  [0, 1],
    outputRange: [C.bgCard, 'rgba(0,191,255,0.28)'],
  });

  return (
    <TouchableWithoutFeedback onPressIn={handlePressIn} onPressOut={handlePressOut}>
      <Animated.View style={[
        styles.pttBtn,
        { backgroundColor: bgColor },
        pressed && { borderColor: C.accent },
      ]}>
        <Text style={styles.pttIcon}>{pressed ? '🔴' : '🎙️'}</Text>
        <Text style={[styles.pttText, pressed && { color: C.accent }]}>
          {pressed ? 'RECORDING...' : 'HOLD TO SPEAK'}
        </Text>
      </Animated.View>
    </TouchableWithoutFeedback>
  );
};

// ─── Bottom Nav ───────────────────────────────────────────────────────────────
const BottomNav: React.FC<{ activeTab: NavTab }> = ({ activeTab }) => {
  const tabs: Array<{ id: NavTab; icon: string; label: string }> = [
    { id: 'telemetry', icon: '📊', label: 'TELEMETRY' },
    { id: 'command',   icon: '🎮', label: 'COMMAND'   },
    { id: 'navigator', icon: '🗺️', label: 'NAVIGATOR' },
  ];
  const handlePress = (id: NavTab) => {
    if (id === 'telemetry') router.push('/');
    if (id === 'navigator') router.push('/navigator');
  };
  return (
    <View style={styles.bottomNav}>
      {tabs.map(tab => {
        const active = activeTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id} style={styles.navTab}
            onPress={() => handlePress(tab.id)} activeOpacity={0.7}
          >
            <Text style={styles.navIcon}>{tab.icon}</Text>
            <Text style={[styles.navLabel, active && styles.navLabelActive]}>{tab.label}</Text>
            {active && <View style={styles.navActiveBar} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function CommandScreen() {
  const { status, telemetry, sendCommand } = useRobotSocket(WS_URL);
  const [cmdLog, setCmdLog] = useState('[WS] Waiting for connection...');
  const isConnected = status === 'connected';

  useEffect(() => {
    if (status === 'connected')    setCmdLog('[WS] Connected · Ready');
    if (status === 'connecting')   setCmdLog('[WS] Connecting...');
    if (status === 'error')        setCmdLog('[WS] Connection failed — check IP in config.ts');
    if (status === 'disconnected') setCmdLog('[WS] Disconnected');
  }, [status]);

  const handleDPad = (cmd: DPadDir) => {
    if (!isConnected) { setCmdLog('[WS] Not connected'); return; }
    const moveMap: Record<DPadDir, { x: number; y: number }> = {
      FWD:   { x: 0,  y: 1  },
      BACK:  { x: 0,  y: -1 },
      LEFT:  { x: -1, y: 0  },
      RIGHT: { x: 1,  y: 0  },
      STOP:  { x: 0,  y: 0  },
    };
    const logMap: Record<DPadDir, string> = {
      FWD:   '[WS:PRIORITY] Motor → Forward',
      BACK:  '[WS:PRIORITY] Motor → Backward',
      LEFT:  '[WS:PRIORITY] Motor → Turn Left',
      RIGHT: '[WS:PRIORITY] Motor → Turn Right',
      STOP:  '[WS:PRIORITY] ⚠ STOP — Emergency halt',
    };
    sendCommand({ type: 'MOVE', ...moveMap[cmd] });
    setCmdLog(logMap[cmd]);
  };

  const handleVoice = (text: string) => {
    if (!isConnected) return;
    sendCommand({ type: 'VOICE', text });
    setCmdLog(`[VOICE] "${text}"`);
  };

  const detection = telemetry?.detections?.[0];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={C.bgSurface} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.logoText}>BLUE</Text>
          <Text style={styles.logoSub}>COMPANION V2.1</Text>
        </View>
        <View style={styles.headerRight}>
          <Text style={[styles.connStatus, {
            color: status === 'connected'  ? C.green :
                   status === 'connecting' ? C.amber : C.red,
          }]}>
            {status.toUpperCase()}
          </Text>
        </View>
      </View>
      <View style={styles.headerDivider} />

      <View style={styles.content}>

        <MJPEGStream connected={isConnected} />

        {detection && (
          <View style={styles.detectionBar}>
            <View style={styles.detBadge}>
              <Text style={styles.detBadgeText}>
                {`${detection.label.toUpperCase()}  ${(detection.conf * 100).toFixed(0)}%  ·  ${detection.pos}`}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.controlsRow}>
          <PTTButton onSend={handleVoice} />
          <View style={styles.dpad}>
            <View style={styles.dpadEmpty} />
            <DPadButton label="▲"    command="FWD"   onPress={handleDPad} />
            <View style={styles.dpadEmpty} />
            <DPadButton label="◀"    command="LEFT"  onPress={handleDPad} />
            <DPadButton label="STOP" command="STOP"  isStop onPress={handleDPad} />
            <DPadButton label="▶"    command="RIGHT" onPress={handleDPad} />
            <View style={styles.dpadEmpty} />
            <DPadButton label="▼"    command="BACK"  onPress={handleDPad} />
            <View style={styles.dpadEmpty} />
          </View>
        </View>

        <View style={styles.cmdLogCard}>
          <Text style={styles.cmdLogText}>{cmdLog}</Text>
        </View>

      </View>

      <BottomNav activeTab="command" />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safeArea:       { flex: 1, backgroundColor: C.bgPrimary },
  header:         { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bgSurface },
  logoText:       { fontFamily: 'ShareTechMono-Regular', fontSize: 22, letterSpacing: 6, color: C.accent },
  logoSub:        { fontFamily: 'ShareTechMono-Regular', fontSize: 11, letterSpacing: 2, color: C.textMuted, marginTop: 2 },
  headerRight:    { flexDirection: 'row', alignItems: 'center', gap: 8 },
  connStatus:     { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1 },
  headerDivider:  { height: 1, backgroundColor: C.accent, opacity: 0.4 },
  content:        { flex: 1, paddingHorizontal: 12 },

  videoPanel:     { width: '100%', backgroundColor: '#000', borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 10, marginTop: 12, overflow: 'hidden', position: 'relative' },
  videoImage:     { width: '100%', height: '100%' },
  noSignal:       { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 6 },
  noSignalIcon:   { fontSize: 32, opacity: 0.3 },
  noSignalText:   { fontFamily: 'ShareTechMono-Regular', fontSize: 12, color: C.textMuted, letterSpacing: 2 },
  noSignalSub:    { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: C.textMuted, opacity: 0.5 },

  badge:          { position: 'absolute', borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  badgeLive:      { top: 8, left: 8 },
  badgeFps:       { top: 8, right: 8, backgroundColor: 'rgba(9,17,26,0.75)', borderWidth: 1, borderColor: C.borderSubtle },
  badgePing:      { bottom: 8, right: 8, backgroundColor: 'rgba(9,17,26,0.75)', borderWidth: 1, borderColor: C.borderSubtle },
  badgeText:      { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: '#fff' },

  detectionBar:   { flexDirection: 'row', marginTop: 6 },
  detBadge:       { backgroundColor: 'rgba(0,229,160,0.12)', borderWidth: 1, borderColor: 'rgba(0,229,160,0.3)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  detBadgeText:   { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.green, letterSpacing: 1 },

  controlsRow:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 10 },
  pttBtn:         { flex: 1, borderWidth: 1.5, borderColor: C.borderStrong, borderRadius: 10, padding: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  pttIcon:        { fontSize: 22 },
  pttText:        { fontFamily: 'ShareTechMono-Regular', fontSize: 11, letterSpacing: 1, color: C.accent },

  dpad:           { flexDirection: 'row', flexWrap: 'wrap', width: 123, gap: 3 },
  dpadBtn:        { width: 39, height: 39, backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  dpadBtnStop:    { backgroundColor: 'rgba(255,75,75,0.1)', borderColor: 'rgba(255,75,75,0.4)' },
  dpadLabel:      { fontSize: 14, color: C.textMuted, fontFamily: 'ShareTechMono-Regular' },
  dpadLabelStop:  { fontSize: 9, color: C.red, letterSpacing: 0.5 },
  dpadEmpty:      { width: 39, height: 39 },

  cmdLogCard:     { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginTop: 8 },
  cmdLogText:     { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, letterSpacing: 1 },

  bottomNav:      { flexDirection: 'row', backgroundColor: C.bgSurface, borderTopWidth: 1, borderTopColor: C.borderSubtle },
  navTab:         { flex: 1, alignItems: 'center', paddingVertical: 10, position: 'relative' },
  navIcon:        { fontSize: 18, marginBottom: 3 },
  navLabel:       { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1.5, color: C.textMuted },
  navLabelActive: { color: C.accent },
  navActiveBar:   { position: 'absolute', bottom: 0, left: '20%', right: '20%', height: 2, backgroundColor: C.accent, borderRadius: 1 },
});
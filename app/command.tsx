import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, TouchableWithoutFeedback,
  StyleSheet, Animated, Easing, Dimensions,
  SafeAreaView, StatusBar,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { router } from 'expo-router';
import { useRobot } from '../context/RobotContext';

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
// MJPEG STREAM — runs inside a WebView to avoid React re-render flicker.
// Double-buffered: while one frame displays, the next is already loading.
// Zero blank frames between swaps = no flicker.
// ─────────────────────────────────────────────────────────────────────────────
function buildStreamHtml(serverIp: string): string {
  const FRAME_URL = `http://${serverIp}:8000/frame`;
  return `
<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:100%; height:100%; background:#000; overflow:hidden; }
  #display {
    width:100%; height:100%;
    object-fit:cover; display:block;
    transform:translateZ(0);
    will-change:contents;
    image-rendering:optimizeSpeed;
  }
  #overlay {
    position:fixed; inset:0;
    display:flex; flex-direction:column;
    align-items:center; justify-content:center;
    gap:8px; background:#09111A;
    font-family:monospace; color:#6B9BB8;
    font-size:13px; letter-spacing:2px;
  }
  #overlay.hidden { display:none; }
  #fps {
    position:fixed; bottom:8px; right:8px;
    background:rgba(9,17,26,0.8);
    border:1px solid rgba(0,191,255,0.25);
    color:#00BFFF; font-family:monospace;
    font-size:10px; padding:2px 8px; border-radius:4px;
  }
</style>
</head>
<body>
<img id="display" />
<div id="overlay">
  <div style="font-size:30px;opacity:0.2">📷</div>
  <div>CONNECTING...</div>
  <div style="font-size:9px;opacity:0.4">${FRAME_URL}</div>
</div>
<div id="fps">— FPS</div>
<script>
  const URL     = '${FRAME_URL}';
  const display = document.getElementById('display');
  const overlay = document.getElementById('overlay');
  const fpsBadge= document.getElementById('fps');
  const buf     = [new Image(), new Image()];
  let   active  = 0;
  let   ready   = false;
  let   frames  = 0;
  let   lastTs  = Date.now();

  function next() {
    const b    = 1 - active;
    buf[b].src = URL + '?t=' + Date.now();
  }

  function onLoad() {
    const b     = 1 - active;
    display.src = buf[b].src;
    active      = b;
    if (!ready) { ready = true; overlay.classList.add('hidden'); }
    frames++;
    const now = Date.now();
    if (now - lastTs >= 1000) {
      fpsBadge.textContent = Math.round(frames * 1000 / (now - lastTs)) + ' FPS';
      frames = 0; lastTs = now;
    }
    next();
  }

  function onError() { setTimeout(next, 250); }

  buf[0].onload = buf[1].onload = onLoad;
  buf[0].onerror = buf[1].onerror = onError;
  next();
</script>
</body>
</html>`.trim();
}

// ─── MJPEG Component ──────────────────────────────────────────────────────────
const MJPEGStream: React.FC<{
  connected: boolean;
  serverIp:  string;
}> = ({ connected, serverIp }) => {
  const VIDEO_H = (SCREEN_W - 24) * (10 / 16);
  const html    = buildStreamHtml(serverIp);

  return (
    <View style={[styles.videoPanel, { height: VIDEO_H }]}>
      {connected ? (
        <WebView
          source={{ html }}
          style={styles.webview}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          javaScriptEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          androidHardwareAccelerationDisabled={false}
          renderToHardwareTextureAndroid
          cacheEnabled={false}
          incognito
        />
      ) : (
        <View style={styles.noSignal}>
          <Text style={styles.noSignalIcon}>📷</Text>
          <Text style={styles.noSignalText}>NO SIGNAL</Text>
          <Text style={styles.noSignalSub}>Not connected to server</Text>
        </View>
      )}

      {/* RN badges — rendered on top of WebView */}
      <View style={[
        styles.badge, styles.badgeLive,
        { backgroundColor: connected ? 'rgba(255,75,75,0.85)' : 'rgba(70,70,70,0.7)' },
      ]}>
        <Text style={styles.badgeText}>{connected ? '● LIVE' : '○ OFFLINE'}</Text>
      </View>

      <View style={[styles.badge, styles.badgeWs]}>
        <Text style={[styles.badgeText, { color: connected ? C.green : C.textMuted }]}>
          {connected ? 'WS ✓' : 'WS ✗'}
        </Text>
      </View>
    </View>
  );
};

// ─── D-Pad Button ─────────────────────────────────────────────────────────────
const DPadButton: React.FC<{
  label:    string;
  command:  DPadDir;
  isStop?:  boolean;
  onPress:  (cmd: DPadDir) => void;
}> = ({ label, command, isStop, onPress }) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.84, duration: 70,  useNativeDriver: true, easing: Easing.out(Easing.ease) }),
      Animated.timing(scale, { toValue: 1,    duration: 110, useNativeDriver: true }),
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
        <Text style={[styles.dpadLabel, isStop && styles.dpadLabelStop]}>
          {label}
        </Text>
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
    // TODO: replace with actual STT result when integrating voice recognition
    onSend('blue go to my desk');
  };

  const bgColor = bg.interpolate({
    inputRange:  [0, 1],
    outputRange: [C.bgCard, 'rgba(0,191,255,0.25)'],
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
            key={tab.id}
            style={styles.navTab}
            onPress={() => handlePress(tab.id)}
            activeOpacity={0.7}
          >
            <Text style={styles.navIcon}>{tab.icon}</Text>
            <Text style={[styles.navLabel, active && styles.navLabelActive]}>
              {tab.label}
            </Text>
            {active && <View style={styles.navActiveBar} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function CommandScreen() {
  const {
    status, telemetry, sendCommand,
    serverIp, disconnect,
  } = useRobot();

  const [cmdLog, setCmdLog] = useState('[WS] Waiting for connection...');
  const isConnected = status === 'connected';

  // Sync log with connection status
  useEffect(() => {
    if (status === 'connected')    setCmdLog('[WS] Connected · Ready');
    if (status === 'connecting')   setCmdLog('[WS] Connecting...');
    if (status === 'error')        setCmdLog('[WS] Connection failed — check server IP');
    if (status === 'disconnected') setCmdLog('[WS] Disconnected');
  }, [status]);

  // ── D-Pad ──────────────────────────────────────────────────────────────────
  const handleDPad = (cmd: DPadDir) => {
    if (!isConnected) {
      setCmdLog('[WS] Not connected — cannot send command');
      return;
    }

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

  // ── Voice ──────────────────────────────────────────────────────────────────
  const handleVoice = (text: string) => {
    if (!isConnected) return;
    sendCommand({ type: 'VOICE', text });
    setCmdLog(`[VOICE] "${text}"`);
  };

  const detection = telemetry?.detections?.[0];
  const dotColor  =
    status === 'connected'  ? C.green :
    status === 'connecting' ? C.amber : C.red;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={C.bgSurface} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <View>
          <Text style={styles.logoText}>BLUE</Text>
          <Text style={styles.logoSub}>{serverIp}</Text>
        </View>
        <View style={styles.headerRight}>
          <Text style={[styles.connStatus, { color: dotColor }]}>
            {status.toUpperCase()}
          </Text>
          {/* Settings */}
          <TouchableOpacity
            style={styles.settingsBtn}
            onPress={() => { disconnect(); router.replace('/connect'); }}
            activeOpacity={0.7}
          >
            <Text style={styles.settingsIcon}>⚙️</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.headerDivider} />

      {/* ── Content ── */}
      <View style={styles.content}>

        {/* Live camera */}
        <MJPEGStream connected={isConnected} serverIp={serverIp} />

        {/* YOLO detection bar */}
        {detection && (
          <View style={styles.detectionBar}>
            <View style={styles.detBadge}>
              <Text style={styles.detBadgeText}>
                {`${detection.label.toUpperCase()}  ${(detection.conf * 100).toFixed(0)}%  ·  ${detection.pos}`}
              </Text>
            </View>
          </View>
        )}

        {/* Controls row */}
        <View style={styles.controlsRow}>

          {/* Push-to-Talk */}
          <PTTButton onSend={handleVoice} />

          {/* D-Pad */}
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

        {/* Command log */}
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
  safeArea:        { flex: 1, backgroundColor: C.bgPrimary },

  // Header
  header:          { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bgSurface },
  logoText:        { fontFamily: 'ShareTechMono-Regular', fontSize: 22, letterSpacing: 6, color: C.accent },
  logoSub:         { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, letterSpacing: 1, marginTop: 2 },
  headerRight:     { flexDirection: 'row', alignItems: 'center', gap: 8 },
  connStatus:      { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1 },
  settingsBtn:     { marginLeft: 4, padding: 4 },
  settingsIcon:    { fontSize: 16 },
  headerDivider:   { height: 1, backgroundColor: C.accent, opacity: 0.4 },

  content:         { flex: 1, paddingHorizontal: 12 },

  // Video panel
  videoPanel:      { width: '100%', backgroundColor: '#000', borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 10, marginTop: 12, overflow: 'hidden', position: 'relative' },
  webview:         { flex: 1, backgroundColor: '#000' },
  noSignal:        { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 6 },
  noSignalIcon:    { fontSize: 32, opacity: 0.3 },
  noSignalText:    { fontFamily: 'ShareTechMono-Regular', fontSize: 12, color: C.textMuted, letterSpacing: 2 },
  noSignalSub:     { fontFamily: 'ShareTechMono-Regular', fontSize: 9,  color: C.textMuted, opacity: 0.5 },

  // Badges
  badge:           { position: 'absolute', borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  badgeLive:       { top: 8, left: 8 },
  badgeWs:         { bottom: 8, right: 8, backgroundColor: 'rgba(9,17,26,0.75)', borderWidth: 1, borderColor: C.borderSubtle },
  badgeText:       { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: '#fff' },

  // Detection bar
  detectionBar:    { flexDirection: 'row', marginTop: 6 },
  detBadge:        { backgroundColor: 'rgba(0,229,160,0.1)', borderWidth: 1, borderColor: 'rgba(0,229,160,0.3)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  detBadgeText:    { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.green, letterSpacing: 1 },

  // Controls
  controlsRow:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 10 },

  // PTT
  pttBtn:          { flex: 1, borderWidth: 1.5, borderColor: C.borderStrong, borderRadius: 10, padding: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  pttIcon:         { fontSize: 22 },
  pttText:         { fontFamily: 'ShareTechMono-Regular', fontSize: 11, letterSpacing: 1, color: C.accent },

  // D-Pad
  dpad:            { flexDirection: 'row', flexWrap: 'wrap', width: 123, gap: 3 },
  dpadBtn:         { width: 39, height: 39, backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  dpadBtnStop:     { backgroundColor: 'rgba(255,75,75,0.1)', borderColor: 'rgba(255,75,75,0.4)' },
  dpadLabel:       { fontSize: 14, color: C.textMuted, fontFamily: 'ShareTechMono-Regular' },
  dpadLabelStop:   { fontSize: 9,  color: C.red, letterSpacing: 0.5 },
  dpadEmpty:       { width: 39, height: 39 },

  // Command log
  cmdLogCard:      { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginTop: 8 },
  cmdLogText:      { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, letterSpacing: 1 },

  // Bottom Nav
  bottomNav:       { flexDirection: 'row', backgroundColor: C.bgSurface, borderTopWidth: 1, borderTopColor: C.borderSubtle },
  navTab:          { flex: 1, alignItems: 'center', paddingVertical: 10, position: 'relative' },
  navIcon:         { fontSize: 18, marginBottom: 3 },
  navLabel:        { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1.5, color: C.textMuted },
  navLabelActive:  { color: C.accent },
  navActiveBar:    { position: 'absolute', bottom: 0, left: '20%', right: '20%', height: 2, backgroundColor: C.accent, borderRadius: 1 },
});
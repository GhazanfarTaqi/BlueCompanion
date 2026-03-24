import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, Animated, Easing,
  StatusBar, SafeAreaView,
} from 'react-native';
import { router } from 'expo-router';
import { useRobotSocket } from '../hooks/useRobotSocket';
import { WS_URL } from '../config';

// ─── Design Tokens ────────────────────────────────────────────────────────────
const C = {
  bgPrimary:    '#09111A',
  bgSurface:    '#0D1B28',
  bgCard:       '#112236',
  accent:       '#00BFFF',
  accentGlow:   'rgba(0,191,255,0.18)',
  borderSubtle: 'rgba(0,191,255,0.20)',
  textPrimary:  '#E0F4FF',
  textMuted:    '#6B9BB8',
  green:        '#00E5A0',
  red:          '#FF4B4B',
  amber:        '#FFB340',
  tsColor:      '#0A7FB5',
};

type OperationMode = 'Patrol' | 'Follow' | 'Standby' | 'Manual';
type NavTab        = 'telemetry' | 'command' | 'navigator';

// ─── Status Dot ───────────────────────────────────────────────────────────────
const StatusDot: React.FC<{ color: string }> = ({ color }) => {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.3, duration: 1000, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
        Animated.timing(opacity, { toValue: 1,   duration: 1000, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
      ])
    ).start();
  }, [opacity]);
  return <Animated.View style={[styles.statusDot, { backgroundColor: color, opacity }]} />;
};

// ─── Vital Card ───────────────────────────────────────────────────────────────
const VitalCard: React.FC<{
  label: string; value: string; valueColor: string;
  subLabel: string; showBar?: boolean; barPercent?: number;
}> = ({ label, value, valueColor, subLabel, showBar, barPercent }) => (
  <View style={styles.vitalCard}>
    <Text style={styles.vitalLabel}>{label}</Text>
    <Text style={[styles.vitalValue, { color: valueColor }]}>{value}</Text>
    {showBar && barPercent !== undefined && (
      <View style={styles.batteryTrack}>
        <View style={[styles.batteryFill, { width: `${barPercent}%` as any, backgroundColor: valueColor }]} />
      </View>
    )}
    <Text style={styles.vitalSub}>{subLabel}</Text>
  </View>
);

// ─── Mode Card ────────────────────────────────────────────────────────────────
const ModeCard: React.FC<{
  id: OperationMode; icon: string; name: string;
  description: string; isActive: boolean; onSelect: (id: OperationMode) => void;
}> = ({ id, icon, name, description, isActive, onSelect }) => (
  <TouchableOpacity
    style={[styles.modeCard, isActive && styles.modeCardActive]}
    onPress={() => onSelect(id)}
    activeOpacity={0.75}
  >
    <Text style={styles.modeIcon}>{icon}</Text>
    <Text style={[styles.modeName, isActive && { color: C.accent }]}>{name}</Text>
    <Text style={styles.modeDesc}>{description}</Text>
  </TouchableOpacity>
);

// ─── Bottom Nav ───────────────────────────────────────────────────────────────
const BottomNav: React.FC<{ activeTab: NavTab }> = ({ activeTab }) => {
  const tabs: Array<{ id: NavTab; icon: string; label: string }> = [
    { id: 'telemetry', icon: '📊', label: 'TELEMETRY' },
    { id: 'command',   icon: '🎮', label: 'COMMAND'   },
    { id: 'navigator', icon: '🗺️', label: 'NAVIGATOR' },
  ];
  const handlePress = (id: NavTab) => {
    if (id === 'command')   router.push('/command');
    if (id === 'navigator') router.push('/navigator');
  };
  return (
    <View style={styles.bottomNav}>
      {tabs.map(tab => {
        const active = activeTab === tab.id;
        return (
          <TouchableOpacity key={tab.id} style={styles.navTab} onPress={() => handlePress(tab.id)} activeOpacity={0.7}>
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
export default function TelemetryScreen() {
  const { status, telemetry, latency, sendCommand } = useRobotSocket(WS_URL);
  const [activeMode, setActiveMode] = useState<OperationMode>('Standby');

  // Keep mode in sync with server
  useEffect(() => {
    if (telemetry?.vitals?.mode) {
      setActiveMode(telemetry.vitals.mode as OperationMode);
    }
  }, [telemetry?.vitals?.mode]);

  const handleModeSelect = (mode: OperationMode) => {
    setActiveMode(mode);
    sendCommand({ type: 'SET_MODE', mode });
  };

  // ── Derived values ─────────────────────────────────────────────────────────
  const battery = telemetry?.vitals?.battery ?? 0;
  const temp    = telemetry?.vitals?.temp    ?? 0;
  const dets    = telemetry?.detections      ?? [];

  const batColor  = battery > 50 ? C.green : battery > 20 ? C.amber : C.red;
  const tempColor = temp >= 70 ? C.red : temp >= 60 ? C.amber : C.green;
  const tempLabel = temp >= 70 ? 'WARNING' : temp >= 60 ? 'Elevated' : 'Normal';
  const latColor  = latency < 50 ? C.green : latency < 150 ? C.amber : C.red;
  const latLabel  = latency < 50 ? 'Excellent' : latency < 150 ? 'Fair' : 'Poor';

  const dotColor =
    status === 'connected'  ? C.green :
    status === 'connecting' ? C.amber : C.red;

  const modes: Array<{ id: OperationMode; icon: string; name: string; desc: string }> = [
    { id: 'Patrol',  icon: '🛡️', name: 'PATROL',          desc: 'Autonomous sweep'  },
    { id: 'Follow',  icon: '👁️', name: 'FOLLOW OBJECT',   desc: 'YOLOv8 tracking'   },
    { id: 'Standby', icon: '💤', name: 'STANDBY',         desc: 'Idle, listening'   },
    { id: 'Manual',  icon: '🕹️', name: 'MANUAL OVERRIDE', desc: 'Full D-Pad control' },
  ];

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
          <Text style={[styles.connStatus, { color: dotColor }]}>{status.toUpperCase()}</Text>
          <StatusDot color={dotColor} />
        </View>
      </View>
      <View style={styles.headerDivider} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* Vitals */}
        <View style={styles.vitalsRow}>
          <VitalCard
            label="BATTERY"
            value={telemetry ? `${battery.toFixed(1)}%` : '—'}
            valueColor={batColor}
            subLabel={telemetry ? (battery > 20 ? 'Discharging' : 'Low Battery') : '—'}
            showBar barPercent={battery}
          />
          <VitalCard
            label="CPU TEMP"
            value={telemetry ? `${temp}°C` : '—'}
            valueColor={tempColor}
            subLabel={telemetry ? tempLabel : '—'}
          />
          <VitalCard
            label="LATENCY"
            value={status === 'connected' ? `${latency}ms` : '—'}
            valueColor={latColor}
            subLabel={status === 'connected' ? latLabel : '—'}
          />
        </View>

        {/* Mode Selector */}
        <Text style={styles.sectionLabel}>OPERATION MODE</Text>
        <View style={styles.modeGrid}>
          {modes.map(m => (
            <ModeCard
              key={m.id} id={m.id} icon={m.icon}
              name={m.name} description={m.desc}
              isActive={activeMode === m.id}
              onSelect={handleModeSelect}
            />
          ))}
        </View>

        {/* System Log */}
        <Text style={styles.sectionLabel}>SYSTEM LOG</Text>
        <View style={styles.logBox}>
          {/* Connection status line */}
          {status !== 'connected' && (
            <View style={styles.logEntry}>
              <Text style={[styles.logText, { color: status === 'connecting' ? C.amber : C.red }]}>
                {status === 'connecting' ? '⏳  Connecting to robot...' : '❌  Connection failed — check IP in config.ts'}
              </Text>
            </View>
          )}

          {/* YOLO detections */}
          {status === 'connected' && dets.length === 0 && (
            <View style={styles.logEntry}>
              <Text style={[styles.logText, { color: C.textMuted }]}>Waiting for detections...</Text>
            </View>
          )}
          {dets.map((d, i) => (
            <View key={i} style={styles.logEntry}>
              <Text style={styles.logTs}>{new Date().toLocaleTimeString('en-GB')}</Text>
              <Text style={styles.logText}>
                {`[YOLO] ${d.label} ${(d.conf * 100).toFixed(0)}% — ${d.pos}`}
              </Text>
            </View>
          ))}

          {/* Last command echoed from server */}
          {telemetry?.vitals?.last_command && telemetry.vitals.last_command !== 'None' && (
            <View style={[styles.logEntry, { marginTop: 4 }]}>
              <Text style={styles.logTs}>{new Date().toLocaleTimeString('en-GB')}</Text>
              <Text style={[styles.logText, { color: C.accent }]}>
                {`[CMD] ${telemetry.vitals.last_command}`}
              </Text>
            </View>
          )}
        </View>

      </ScrollView>

      <BottomNav activeTab="telemetry" />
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
  statusDot:      { width: 8, height: 8, borderRadius: 4 },
  headerDivider:  { height: 1, backgroundColor: C.accent, opacity: 0.4 },
  scroll:         { flex: 1 },
  scrollContent:  { paddingBottom: 20 },
  vitalsRow:      { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 10 },
  vitalCard:      { flex: 1, backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 8, padding: 10 },
  vitalLabel:     { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 1.5, color: C.textMuted, marginBottom: 6 },
  vitalValue:     { fontFamily: 'ShareTechMono-Regular', fontSize: 18, lineHeight: 22 },
  batteryTrack:   { height: 4, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 2, overflow: 'hidden', marginTop: 5 },
  batteryFill:    { height: '100%', borderRadius: 2 },
  vitalSub:       { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: C.textMuted, marginTop: 3 },
  sectionLabel:   { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 2, color: C.textMuted, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
  modeGrid:       { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12 },
  modeCard:       { width: '47.5%', backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 8, padding: 12 },
  modeCardActive: { borderColor: C.accent, backgroundColor: C.accentGlow },
  modeIcon:       { fontSize: 22, marginBottom: 6 },
  modeName:       { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1, color: C.textPrimary, marginBottom: 4 },
  modeDesc:       { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: C.textMuted },
  logBox:         { marginHorizontal: 12, marginBottom: 14, backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 10, padding: 10 },
  logEntry:       { flexDirection: 'row', gap: 8, marginBottom: 4 },
  logTs:          { fontFamily: 'ShareTechMono-Regular', fontSize: 11, color: C.tsColor, minWidth: 64 },
  logText:        { fontFamily: 'ShareTechMono-Regular', fontSize: 11, color: C.textPrimary, flex: 1 },
  bottomNav:      { flexDirection: 'row', backgroundColor: C.bgSurface, borderTopWidth: 1, borderTopColor: C.borderSubtle },
  navTab:         { flex: 1, alignItems: 'center', paddingVertical: 10, position: 'relative' },
  navIcon:        { fontSize: 18, marginBottom: 3 },
  navLabel:       { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1.5, color: C.textMuted },
  navLabelActive: { color: C.accent },
  navActiveBar:   { position: 'absolute', bottom: 0, left: '20%', right: '20%', height: 2, backgroundColor: C.accent, borderRadius: 1 },
});

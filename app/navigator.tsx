import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  Easing,
  Dimensions,
  GestureResponderEvent,
  SafeAreaView,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';

const { width: SCREEN_W } = Dimensions.get('window');
const MAP_SIZE = SCREEN_W - 24;

// ─── Design Tokens ────────────────────────────────────────────────────────────
const C = {
  bgPrimary:    '#09111A',
  bgSurface:    '#0D1B28',
  bgCard:       '#112236',
  accent:       '#00BFFF',
  borderSubtle: 'rgba(0,191,255,0.20)',
  textMuted:    '#6B9BB8',
  green:        '#00E5A0',
  amber:        '#FFB340',
  roomBorder:   'rgba(0,191,255,0.25)',
  roomFill:     'rgba(0,191,255,0.05)',
  roomLabel:    'rgba(0,191,255,0.50)',
};

// ─── Types ────────────────────────────────────────────────────────────────────
type NavTab = 'telemetry' | 'command' | 'navigator';

interface RoomDef {
  label: string;
  left: string;
  top: string;
  width: string;
  height: string;
}

interface SavedDest {
  label: string;
  leftPct: number;
  topPct: number;
  roomName: string;
}

interface Position {
  left: number;
  top: number;
}

// ─── Room Definitions ─────────────────────────────────────────────────────────
const ROOMS: RoomDef[] = [
  { label: 'LIVING ROOM', left: '5%',  top: '5%',  width: '42%', height: '38%' },
  { label: 'KITCHEN',     left: '52%', top: '5%',  width: '43%', height: '28%' },
  { label: 'OFFICE',      left: '52%', top: '38%', width: '43%', height: '35%' },
  { label: 'BEDROOM',     left: '5%',  top: '48%', width: '42%', height: '47%' },
  { label: 'HALLWAY',     left: '52%', top: '78%', width: '43%', height: '17%' },
];

const SAVED_DESTS: SavedDest[] = [
  { label: '📍 Kitchen',  leftPct: 0.74, topPct: 0.18, roomName: 'Kitchen' },
  { label: '📍 My Desk',  leftPct: 0.74, topPct: 0.55, roomName: 'My Desk' },
  { label: '📍 Bedroom',  leftPct: 0.22, topPct: 0.72, roomName: 'Bedroom' },
  { label: '📍 Hallway',  leftPct: 0.74, topPct: 0.87, roomName: 'Hallway' },
];

// ─── Waypoint Dot ─────────────────────────────────────────────────────────────
const WaypointDot: React.FC<{ left: number; top: number }> = ({ left, top }) => {
  const scale   = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale,   { toValue: 1.8, duration: 750, useNativeDriver: true }),
          Animated.timing(scale,   { toValue: 1,   duration: 750, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0.3, duration: 750, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 1,   duration: 750, useNativeDriver: true }),
        ]),
      ])
    ).start();
  }, [scale, opacity]);

  return (
    <View style={{ position: 'absolute', left: left * MAP_SIZE - 6, top: top * MAP_SIZE - 6, width: 12, height: 12, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.amber, transform: [{ scale }], opacity }} />
    </View>
  );
};

// ─── Robot Marker ─────────────────────────────────────────────────────────────
const RobotMarker: React.FC<{ pos: Position }> = ({ pos }) => {
  const animLeft = useRef(new Animated.Value(pos.left * MAP_SIZE - 10)).current;
  const animTop  = useRef(new Animated.Value(pos.top  * MAP_SIZE - 10)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(animLeft, { toValue: pos.left * MAP_SIZE - 10, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      Animated.timing(animTop,  { toValue: pos.top  * MAP_SIZE - 10, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
    ]).start();
  }, [pos, animLeft, animTop]);

  return (
    <Animated.View style={{ position: 'absolute', left: animLeft, top: animTop, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}>
      {/* Outer ring */}
      <View style={{ position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,191,255,0.2)', borderWidth: 1.5, borderColor: C.accent }} />
      {/* Inner dot */}
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent }} />
      {/* Direction arrow */}
      <View style={{ position: 'absolute', top: -4, left: 7, width: 0, height: 0, borderLeftWidth: 3, borderRightWidth: 3, borderBottomWidth: 5, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: C.accent }} />
    </Animated.View>
  );
};

// ─── Bottom Nav ───────────────────────────────────────────────────────────────
const BottomNav: React.FC<{ activeTab: NavTab }> = ({ activeTab }) => {
  const tabs: Array<{ id: NavTab; icon: string; label: string }> = [
    { id: 'telemetry', icon: '📊', label: 'TELEMETRY' },
    { id: 'command',   icon: '🎮', label: 'COMMAND' },
    { id: 'navigator', icon: '🗺️', label: 'NAVIGATOR' },
  ];

  const handlePress = (id: NavTab) => {
    if (id === 'telemetry') router.push('/');
    if (id === 'command')   router.push('/command');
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
export default function NavigatorScreen() {
  const [robotPos,   setRobotPos]   = useState<Position>({ left: 0.22, top: 0.22 });
  const [waypoint,   setWaypoint]   = useState<Position | null>(null);
  const [statusText, setStatusText] = useState('Tap map to set waypoint · BLUE at ');
  const [statusRoom, setStatusRoom] = useState('Living Room');
  const [navigating, setNavigating] = useState(false);

  const navigate = (left: number, top: number, roomName: string) => {
    if (navigating) return;
    setWaypoint({ left, top });
    setStatusText('Navigating to ');
    setStatusRoom(roomName);
    setNavigating(true);

    setTimeout(() => {
      setRobotPos({ left, top });
      setTimeout(() => {
        setWaypoint(null);
        setStatusText('Arrived at ');
        setStatusRoom(roomName);
        setNavigating(false);
      }, 700);
    }, 600);
  };

  const handleMapTap = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    const left = Math.min(Math.max(locationX / MAP_SIZE, 0), 1);
    const top  = Math.min(Math.max(locationY / MAP_SIZE, 0), 1);
    const coord = `X:${(left * 100).toFixed(0)} Y:${(top * 100).toFixed(0)}`;
    navigate(left, top, coord);
  };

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
          <Text style={styles.ipText}>192.168.1.42</Text>
          <View style={styles.statusDot} />
        </View>
      </View>
      <View style={styles.headerDivider} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* Map */}
        <View style={styles.mapPanel}>
          <TouchableOpacity activeOpacity={1} onPress={handleMapTap} style={styles.mapTouchArea}>
            {ROOMS.map(room => (
              <View key={room.label} style={[styles.room, { left: room.left, top: room.top, width: room.width, height: room.height }]}>
                <Text style={styles.roomLabel}>{room.label}</Text>
              </View>
            ))}
            {waypoint && <WaypointDot left={waypoint.left} top={waypoint.top} />}
            <RobotMarker pos={robotPos} />
          </TouchableOpacity>
        </View>

        {/* Status */}
        <Text style={styles.statusBar}>
          {statusText}
          <Text style={styles.statusHighlight}>{statusRoom}</Text>
        </Text>

        {/* Saved Destinations */}
        <Text style={styles.sectionLabel}>SAVED DESTINATIONS</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {SAVED_DESTS.map(dest => (
            <TouchableOpacity
              key={dest.label}
              style={styles.chip}
              onPress={() => navigate(dest.leftPct, dest.topPct, dest.roomName)}
              activeOpacity={0.7}
            >
              <Text style={styles.chipText}>{dest.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

      </ScrollView>

      <BottomNav activeTab="navigator" />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safeArea:         { flex: 1, backgroundColor: C.bgPrimary },
  header:           { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bgSurface },
  logoText:         { fontFamily: 'ShareTechMono-Regular', fontSize: 22, letterSpacing: 6, color: C.accent },
  logoSub:          { fontFamily: 'ShareTechMono-Regular', fontSize: 11, letterSpacing: 2, color: C.textMuted, marginTop: 2 },
  headerRight:      { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ipText:           { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted },
  statusDot:        { width: 8, height: 8, borderRadius: 4, backgroundColor: C.green },
  headerDivider:    { height: 1, backgroundColor: C.accent, opacity: 0.4 },
  scroll:           { flex: 1 },
  scrollContent:    { paddingBottom: 20 },

  mapPanel:         { width: MAP_SIZE, height: MAP_SIZE, alignSelf: 'center', marginTop: 12, backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 10, overflow: 'hidden' },
  mapTouchArea:     { width: MAP_SIZE, height: MAP_SIZE, position: 'relative' },
  room:             { position: 'absolute', backgroundColor: C.roomFill, borderWidth: 1, borderColor: C.roomBorder, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  roomLabel:        { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 1.5, color: C.roomLabel, textAlign: 'center' },

  statusBar:        { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: C.textMuted, letterSpacing: 1, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 },
  statusHighlight:  { color: C.green },

  sectionLabel:     { fontFamily: 'ShareTechMono-Regular', fontSize: 9, letterSpacing: 2, color: C.textMuted, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },

  chipsRow:         { paddingHorizontal: 12, gap: 8, flexDirection: 'row', paddingBottom: 4 },
  chip:             { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.borderSubtle, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  chipText:         { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1, color: C.accent },

  bottomNav:        { flexDirection: 'row', backgroundColor: C.bgSurface, borderTopWidth: 1, borderTopColor: C.borderSubtle },
  navTab:           { flex: 1, alignItems: 'center', paddingVertical: 10, position: 'relative' },
  navIcon:          { fontSize: 18, marginBottom: 3 },
  navLabel:         { fontFamily: 'ShareTechMono-Regular', fontSize: 10, letterSpacing: 1.5, color: C.textMuted },
  navLabelActive:   { color: C.accent },
  navActiveBar:     { position: 'absolute', bottom: 0, left: '20%', right: '20%', height: 2, backgroundColor: C.accent, borderRadius: 1 },
});

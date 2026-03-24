import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import {
  RTCPeerConnection,
  RTCSessionDescription,
  RTCView,
  MediaStream,
  mediaDevices,
} from 'react-native-webrtc';

const PI_IP = '192.168.1.2';       // ← your Pi's IP
const OFFER_URL = `http://${PI_IP}:8081/offer`;

const LiveCameraFeed: React.FC = () => {
  const [stream, setStream]     = useState<MediaStream | null>(null);
  const [status, setStatus]     = useState<'connecting' | 'live' | 'error'>('connecting');
  const pcRef = useRef<RTCPeerConnection | null>(null);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      try {
        // 1. Create peer connection
        const pc = new RTCPeerConnection({
          iceServers: [],          // LAN only — no STUN/TURN needed
        });
        pcRef.current = pc;

        // 2. Listen for incoming video track from Pi
        pc.ontrack = (event) => {
          if (!cancelled && event.streams[0]) {
            setStream(event.streams[0]);
            setStatus('live');
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setStatus('error');
          }
        };

        // 3. Create offer (receive-only — we're not sending video)
        const offer = await pc.createOffer({
          offerToReceiveVideo: true,
          offerToReceiveAudio: true,
        });
        await pc.setLocalDescription(offer);

        // 4. Send offer to Pi, get answer
        const response = await fetch(OFFER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sdp:  pc.localDescription?.sdp,
            type: pc.localDescription?.type,
          }),
        });

        const answer = await response.json();
        await pc.setRemoteDescription(
          new RTCSessionDescription({ sdp: answer.sdp, type: answer.type })
        );

      } catch (err) {
        console.error('WebRTC error:', err);
        if (!cancelled) setStatus('error');
      }
    };

    start();

    // Cleanup on unmount
    return () => {
      cancelled = true;
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, []);

  return (
    <View style={camStyles.container}>
      {stream ? (
        <RTCView
          streamURL={stream.toURL()}
          style={camStyles.video}
          objectFit="cover"
          mirror={false}
        />
      ) : (
        <View style={camStyles.placeholder}>
          <Text style={camStyles.placeholderText}>
            {status === 'connecting' ? '⏳  CONNECTING...' : '❌  NO SIGNAL'}
          </Text>
          <Text style={camStyles.placeholderSub}>{PI_IP}:8080</Text>
        </View>
      )}

      {/* Overlay badges — always on top */}
      <View style={camStyles.liveBadge}>
        <Text style={camStyles.liveBadgeText}>
          {status === 'live' ? '● LIVE' : status === 'error' ? '● OFFLINE' : '● CONNECTING'}
        </Text>
      </View>
      <View style={camStyles.fpsBadge}>
        <Text style={camStyles.fpsBadgeText}>15 FPS</Text>
      </View>
      <View style={camStyles.pingBadge}>
        <Text style={camStyles.pingBadgeText}>12ms</Text>
      </View>
    </View>
  );
};

const camStyles = StyleSheet.create({
  container:      { width: '100%', backgroundColor: '#000', borderWidth: 1, borderColor: 'rgba(0,191,255,0.20)', borderRadius: 10, overflow: 'hidden', position: 'relative' },
  video:          { width: '100%', height: '100%' },
  placeholder:    { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  placeholderText:{ fontFamily: 'ShareTechMono-Regular', fontSize: 13, color: '#6B9BB8', letterSpacing: 2 },
  placeholderSub: { fontFamily: 'ShareTechMono-Regular', fontSize: 10, color: '#3a5a7a' },
  liveBadge:      { position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(255,75,75,0.85)', borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  liveBadgeText:  { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: '#fff' },
  fpsBadge:       { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(9,17,26,0.7)', borderWidth: 1, borderColor: 'rgba(0,191,255,0.20)', borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  fpsBadgeText:   { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: '#00BFFF' },
  pingBadge:      { position: 'absolute', bottom: 8, right: 8, backgroundColor: 'rgba(9,17,26,0.7)', borderWidth: 1, borderColor: 'rgba(0,191,255,0.20)', borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  pingBadgeText:  { fontFamily: 'ShareTechMono-Regular', fontSize: 9, color: '#00E5A0' },
});

export default LiveCameraFeed;
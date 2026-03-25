import React, {
  createContext, useContext, useState,
  useEffect, useRef, useCallback, ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_IP, STORAGE_KEY_IP,
  makeWsUrl, makeFrameUrl, makeHealthUrl,
} from '../config';
import { Detection, Vitals } from '../hooks/useRobotSocket';

// ─── Types ────────────────────────────────────────────────────────────────────
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface TelemetryPayload {
  vitals:     Vitals;
  detections: Detection[];
}

interface RobotContextValue {
  // IP management
  serverIp:     string;
  setServerIp:  (ip: string) => void;
  saveIp:       (ip: string) => Promise<void>;

  // Derived URLs
  wsUrl:        string;
  frameUrl:     string;
  healthUrl:    string;

  // Connection
  status:       ConnectionStatus;
  connect:      (ip?: string) => void;
  disconnect:   () => void;

  // Data
  telemetry:    TelemetryPayload | null;
  latency:      number;

  // Commands
  sendCommand:  (payload: object) => void;
}

// ─── Context ──────────────────────────────────────────────────────────────────
const RobotContext = createContext<RobotContextValue | null>(null);

export function useRobot(): RobotContextValue {
  const ctx = useContext(RobotContext);
  if (!ctx) throw new Error('useRobot must be used inside RobotProvider');
  return ctx;
}

// ─── Provider ─────────────────────────────────────────────────────────────────
export function RobotProvider({ children }: { children: ReactNode }) {
  const [serverIp,  setServerIp]  = useState(DEFAULT_IP);
  const [status,    setStatus]    = useState<ConnectionStatus>('disconnected');
  const [telemetry, setTelemetry] = useState<TelemetryPayload | null>(null);
  const [latency,   setLatency]   = useState(0);

  const wsRef      = useRef<WebSocket | null>(null);
  const pingRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const pingSentAt = useRef(0);

  // ── Load saved IP on mount ─────────────────────────────────────────────────
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY_IP).then(saved => {
      if (saved) setServerIp(saved);
    });
  }, []);

  // ── Save IP to storage ─────────────────────────────────────────────────────
  const saveIp = useCallback(async (ip: string) => {
    setServerIp(ip);
    await AsyncStorage.setItem(STORAGE_KEY_IP, ip);
  }, []);

  // ── Derived URLs ───────────────────────────────────────────────────────────
  const wsUrl     = makeWsUrl(serverIp);
  const frameUrl  = makeFrameUrl(serverIp);
  const healthUrl = makeHealthUrl(serverIp);

  // ── Connect ────────────────────────────────────────────────────────────────
  const connect = useCallback((ip?: string) => {
    const targetIp = ip ?? serverIp;
    const url      = makeWsUrl(targetIp);

    if (wsRef.current) wsRef.current.close();
    setStatus('connecting');
    setTelemetry(null);

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('connected');
      // Ping every 3s to measure latency
      pingRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          pingSentAt.current = Date.now();
          ws.send(JSON.stringify({ type: 'PING' }));
        }
      }, 3000);
    };

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'telemetry') setTelemetry(msg.payload);
        if (msg.type === 'PONG')      setLatency(Date.now() - pingSentAt.current);
      } catch { /* ignore malformed */ }
    };

    ws.onerror = () => setStatus('error');

    ws.onclose = () => {
      setStatus('disconnected');
      if (pingRef.current) clearInterval(pingRef.current);
    };
  }, [serverIp]);

  // ── Disconnect ─────────────────────────────────────────────────────────────
  const disconnect = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: 'DISCONNECT' }));
    wsRef.current?.close();
    wsRef.current = null;
    if (pingRef.current) clearInterval(pingRef.current);
    setStatus('disconnected');
    setTelemetry(null);
  }, []);

  // ── Send command ───────────────────────────────────────────────────────────
  const sendCommand = useCallback((payload: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      wsRef.current?.close();
      if (pingRef.current) clearInterval(pingRef.current);
    };
  }, []);

  return (
    <RobotContext.Provider value={{
      serverIp, setServerIp, saveIp,
      wsUrl, frameUrl, healthUrl,
      status, connect, disconnect,
      telemetry, latency,
      sendCommand,
    }}>
      {children}
    </RobotContext.Provider>
  );
}
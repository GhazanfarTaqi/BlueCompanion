import { useEffect, useRef, useState, useCallback } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────
export interface Detection {
  label: string;
  conf:  number;
  bbox:  number[];
  pos:   string;
}

export interface Vitals {
  battery:      number;
  temp:         number;
  mode:         string;
  status:       string;
  last_command: string;
}

export interface TelemetryPayload {
  vitals:     Vitals;
  detections: Detection[];
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useRobotSocket(url: string) {
  const wsRef = useRef<WebSocket | null>(null);

  const [status,    setStatus]    = useState<ConnectionStatus>('disconnected');
  const [telemetry, setTelemetry] = useState<TelemetryPayload | null>(null);
  const [latency,   setLatency]   = useState<number>(0);

  // Track ping round-trip
  const pingRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const pingSentAt  = useRef<number>(0);

  // ── Connect ────────────────────────────────────────────────────────────────
  const connect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
    }

    setStatus('connecting');
    const socket = new WebSocket(url);
    wsRef.current = socket;

    socket.onopen = () => {
      setStatus('connected');

      // Measure latency every 3 s by timing a round-trip PING/PONG
      pingRef.current = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          pingSentAt.current = Date.now();
          socket.send(JSON.stringify({ type: 'PING' }));
        }
      }, 3000);
    };

    socket.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);

        if (msg.type === 'telemetry') {
          setTelemetry(msg.payload as TelemetryPayload);
        }

        if (msg.type === 'PONG') {
          setLatency(Date.now() - pingSentAt.current);
        }
      } catch {
        // ignore malformed frames
      }
    };

    socket.onerror = () => {
      setStatus('error');
    };

    socket.onclose = () => {
      setStatus('disconnected');
      if (pingRef.current) clearInterval(pingRef.current);
    };
  }, [url]);

  // ── Disconnect ─────────────────────────────────────────────────────────────
  const disconnect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.send(JSON.stringify({ type: 'DISCONNECT' }));
      wsRef.current.close();
      wsRef.current = null;
    }
    if (pingRef.current) clearInterval(pingRef.current);
    setStatus('disconnected');
  }, []);

  // ── Send any command ───────────────────────────────────────────────────────
  const sendCommand = useCallback((payload: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // ── Auto-connect on mount, disconnect on unmount ───────────────────────────
  useEffect(() => {
    connect();
    return () => {
      if (wsRef.current) wsRef.current.close();
      if (pingRef.current) clearInterval(pingRef.current);
    };
  }, [connect]);

  return { status, telemetry, latency, connect, disconnect, sendCommand };
}

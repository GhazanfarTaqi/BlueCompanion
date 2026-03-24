// ─── Change this to your laptop/Pi IP address ─────────────────────────────
// Run `ipconfig` on Windows or `hostname -I` on Pi to find it
export const SERVER_IP   = '192.168.1.2';

export const WS_URL      = `ws://${SERVER_IP}:8000/ws/robot`;
export const WEBRTC_URL  = `http://${SERVER_IP}:8000/offer`;
export const HEALTH_URL  = `http://${SERVER_IP}:8000/health`;

// Default IP shown in the connect screen input field
export const DEFAULT_IP   = '192.168.1.2';
export const WS_PORT      = 8000;
export const WEBRTC_PORT  = 8000;

// Build URLs from a given IP
export const makeWsUrl     = (ip: string) => `ws://${ip}:${WS_PORT}/ws/robot`;
export const makeFrameUrl  = (ip: string) => `http://${ip}:${WS_PORT}/frame`;
export const makeHealthUrl = (ip: string) => `http://${ip}:${WS_PORT}/health`;
export const makeOfferUrl  = (ip: string) => `http://${ip}:${WEBRTC_PORT}/offer`;

// AsyncStorage key
export const STORAGE_KEY_IP = '@blue_server_ip';
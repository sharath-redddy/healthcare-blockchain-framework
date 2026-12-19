// Keep cookie-based development requests on the same site as the UI.
const local = window.location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
export const API_BASE_URL = import.meta.env.VITE_HOSTED === 'true'
  ? window.location.origin
  : import.meta.env.VITE_API_BASE_URL || `http://${local}:4000`;

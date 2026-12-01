import { parserLimits } from './index.js';

export type ParserHealth = Readonly<{ live: true; ready: boolean; reason?: 'socket_unavailable' }>;

export function parserHealth(socketReady: boolean): ParserHealth {
  void parserLimits();
  return socketReady ? { live: true, ready: true } : { live: true, ready: false, reason: 'socket_unavailable' };
}

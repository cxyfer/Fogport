import type { SeatId } from '@platform/game-sdk';
import type { FView } from './types';
import { adjacent as adj, isEncrypted, nextAlive } from './util';

export const adjacent = (v: FView, a: SeatId, b: SeatId) => adj(v, a, b);
export const isEncryptedFor = (v: FView, token: string) => isEncrypted(v, token);
export const nextAliveV = (v: FView, from: SeatId) => nextAlive(v, from, 'cw');

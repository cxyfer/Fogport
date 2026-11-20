import type { FCmd, FView } from '@fogport/rules';
import type { BotProvider } from '@platform/game-sdk';
import { easy } from './easy';
import { hard } from './hard';
import { normal } from './normal';

export { easy } from './easy';
export { normal, normalDecide } from './normal';
export { hard, makeHard, type HardOptions } from './hard';
export { beliefs } from './belief';
export { runMatch, type SimResult, type SimOptions, type SimSeat } from './sim';
export * from './stats';

export const fogportBots: BotProvider<FView, FCmd> = {
  gameId: 'fogport',
  policies: { easy, normal, hard },
};

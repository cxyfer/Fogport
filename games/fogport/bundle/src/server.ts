// 《霧港》遊戲套件的伺服器入口（GAME_MODULE §9）：規則引擎＋電腦策略
import { fogportBots } from '@fogport/bots';
import { fogport } from '@fogport/rules';
import type { GameServerEntry } from '@platform/game-sdk';

const entry: GameServerEntry = {
  // 依規則版本由舊到新；之後改規則時把凍結的舊版本放在前面（GAME_MODULE §8）
  modules: [{ module: fogport, bots: fogportBots }],
};

export default entry;

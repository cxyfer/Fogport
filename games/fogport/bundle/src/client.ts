// 《霧港》遊戲套件的前端入口（GAME_MODULE §9）：牌桌畫面＋前端用的規則（legal 與重播）
import { fogportClient } from '@fogport/client';
import { fogport } from '@fogport/rules';
import type { GameClientEntry } from '@platform/ui-kit';

const entry: GameClientEntry = {
  client: fogportClient,
  rules: [fogport],
};

export default entry;

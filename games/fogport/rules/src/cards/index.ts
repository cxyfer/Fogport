import { mergeImpls, type CardImpl, type CardImplMap } from '../registry';
import { burnCard } from './burn';
import { cancelRecvCard } from './cancelRecv';
import { commissionCard } from './commission';
import { consignCard } from './consign';
import { divertCard } from './divert';
import { dossierCard } from './dossier';
import { fogCard } from './fog';
import { interceptCard } from './intercept';
import { lockCard } from './lock';
import { noticeCard } from './notice';
import { peekCard } from './peek';
import { probeCard } from './probe';
import { rebalanceCard } from './rebalance';
import { resupplyCard } from './resupply';
import { rummageCard } from './rummage';
import { skipCard } from './skip';
import { swapCard } from './swap';
import { voidCard } from './void';
import { wagerCard } from './wager';

// 19 種牌效果的註冊表。每種牌一個檔案；兩套規則組共用同一個檔案，行為不同時在檔案內依 ruleset 分支。
// 合併時檢查 effect 與 key 一致、沒有重複。
const all: CardImpl[] = [
  voidCard, peekCard, interceptCard, consignCard, cancelRecvCard, lockCard, swapCard, burnCard, divertCard, resupplyCard,
  dossierCard, rummageCard, probeCard, commissionCard, noticeCard, skipCard, wagerCard, rebalanceCard, fogCard,
];

export const CARD_IMPLS = mergeImpls(all.map((i) => ({ [i.effect]: i }))) as CardImplMap;

import { useState } from 'react';
import type { ReactNode } from 'react';
import { CONTENT_TEXT, DECKS, RULESET_ACTIONS } from '@fogport/content';
import type { ActionId, RulesetKey } from '@fogport/content';
import type { Locale } from '@platform/ui-kit';
import { CardBack, CardFace, IntelStrip } from './Card';
import { ACTION_ICON_NAMES, ActionIcon, ICON_NAMES, Icon } from './icons';
import { ClassMark, FactionMark } from './marks';
import { FolderBack, Portrait } from './Portrait';
import { LEGACY_PORTRAIT_IDS, NEW_PORTRAIT_ROSTER } from './portraitSpecs';
import { Stamp } from './Stamp';
import type { StampKind } from './Stamp';

const STAMP_KINDS: StampKind[] = ['received', 'void', 'eliminated', 'knocked-out', 'secret', 'winner'];

function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="fa-gallery__section">
      <h3 className="fa-gallery__title">{props.title}</h3>
      <div className="fa-gallery__grid">{props.children}</div>
    </section>
  );
}

function Cell(props: { label: string; children: ReactNode }) {
  return (
    <figure className="fa-gallery__cell">
      {props.children}
      <figcaption>{props.label}</figcaption>
    </figure>
  );
}

/** 人物肖像的檢視範圍：新 25 位（c01–c25）、舊 21 位（h01–h21）或全部 */
type PortraitView = 'new' | 'legacy' | 'all';

/** 某規則組中某種功能牌的牌：取牌庫中前幾張（探口風與布告各張的身分動作表不同，多取幾張對照） */
function actionTokens(rs: RulesetKey, action: ActionId): string[] {
  const hasTable = action === 'probe' || action === 'notice';
  return DECKS[rs]
    .filter((c) => c.action === action)
    .slice(0, hasTable ? 3 : 1)
    .map((c) => c.token);
}

/** 全部資產一頁展示，用來截圖做色盲與對比檢查（A-06） */
export function AssetGallery(props: { locale: Locale; ruleset?: RulesetKey }) {
  const { locale, ruleset } = props;
  const zh = locale === 'zh-TW';
  const t = CONTENT_TEXT[locale];
  const rulesets: RulesetKey[] = ruleset ? [ruleset] : ['brisk', 'classic'];
  const [view, setView] = useState<PortraitView>('new');
  // 功能牌區依規則組切換（輕快 15 種、經典 13 種）；沒有指定規則組時預設輕快
  const [fnRuleset, setFnRuleset] = useState<RulesetKey>(ruleset ?? 'brisk');
  const fnTokens = RULESET_ACTIONS[fnRuleset].flatMap((a) => actionTokens(fnRuleset, a).map((tk, i) => ({ a, tk, i })));

  // 新 25 位用字面常數的名冊；舊 21 位的名字仍從 content 取，取不到就只顯示 id
  const portraits: Array<{ id: string; label: string; title: string }> = [
    ...(view === 'legacy' ? [] : NEW_PORTRAIT_ROSTER.map((r) => ({ id: r.id, label: `${r.id} ${r.name} ${r.title}`, title: `${r.name}，${r.title}` }))),
    ...(view === 'new'
      ? []
      : LEGACY_PORTRAIT_IDS.map((id) => {
          const name = (t.characters as Record<string, { name: string; title: string } | undefined>)[id];
          return { id, label: `${id} ${name?.name ?? ''} ${name?.title ?? ''}`, title: name ? `${name.name}，${name.title}` : id };
        })),
  ];
  const views: Array<[PortraitView, string]> = [
    ['new', zh ? '新 25 位' : 'New 25'],
    ['legacy', zh ? '舊 21 位' : 'Legacy 21'],
    ['all', zh ? '全部' : 'All'],
  ];

  return (
    <div className="fa-gallery">
      <Section title={zh ? '圖示' : 'Icons'}>
        {ICON_NAMES.map((n) => (
          <Cell key={n} label={n}>
            <Icon name={n} size={40} title={n} />
          </Cell>
        ))}
      </Section>

      <Section title={zh ? '類別與陣營記號' : 'Class and faction marks'}>
        {(['tide', 'amber', 'forgery'] as const).map((c) => (
          <Cell key={c} label={t.classes[c]}>
            <ClassMark cls={c} size={48} title={t.classes[c]} />
          </Cell>
        ))}
        {(['tide', 'amber', 'drifter'] as const).map((f) => (
          <Cell key={f} label={t.factions[f].name}>
            <FactionMark faction={f} size={48} title={t.factions[f].name} />
          </Cell>
        ))}
      </Section>

      <section className="fa-gallery__section" data-portrait-section>
        <h3 className="fa-gallery__title">
          {zh ? '人物肖像' : 'Portraits'}
          <span className="fa-gallery__filter" role="group" aria-label={zh ? '人物肖像範圍' : 'Portrait set'}>
            {views.map(([v, label]) => (
              <button key={v} type="button" data-portrait-filter={v} aria-pressed={view === v} onClick={() => setView(v)}>
                {label}
              </button>
            ))}
          </span>
        </h3>
        <div className="fa-gallery__grid">
          {portraits.map((p) => (
            <Cell key={p.id} label={p.label}>
              <Portrait id={p.id} size={128} title={p.title} />
            </Cell>
          ))}
          <Cell label="dimmed">
            <Portrait id="c01" size={128} dimmed />
          </Cell>
          <Cell label="neutral">
            <Portrait id="unknown" size={128} />
          </Cell>
          <Cell label="FolderBack">
            <FolderBack size={128} />
          </Cell>
        </div>
      </section>

      <Section title={zh ? '功能牌圖示（19 種，由大到小與紙面上）' : 'Function card icons (19; large, small, on paper)'}>
        {ACTION_ICON_NAMES.map((a) => (
          <Cell key={a} label={`${a} ${t.actions[a].name}`}>
            <div className="fa-gallery__sizes" data-action-icon={a}>
              <ActionIcon action={a} size={56} title={t.actions[a].name} />
              <ActionIcon action={a} size={28} />
              <ActionIcon action={a} size={18} />
              <span className="fa-gallery__paper">
                <ActionIcon action={a} size={28} />
              </span>
            </div>
          </Cell>
        ))}
      </Section>

      <section className="fa-gallery__section" data-action-section>
        <h3 className="fa-gallery__title">
          {zh ? '功能牌' : 'Function cards'}
          <span className="fa-gallery__filter" role="group" aria-label={zh ? '功能牌規則組' : 'Function card ruleset'}>
            {(['brisk', 'classic'] as const).map((k) => (
              <button key={k} type="button" data-action-filter={k} aria-pressed={fnRuleset === k} onClick={() => setFnRuleset(k)}>
                {t.rulesets[k].name}（{RULESET_ACTIONS[k].length}）
              </button>
            ))}
          </span>
        </h3>
        <div className="fa-gallery__grid">
          {fnTokens.map(({ a, tk, i }) => (
            <Cell key={tk} label={`${a}${i ? ` #${i + 1}` : ''} · ${tk}`}>
              <CardFace token={tk} ruleset={fnRuleset} locale={locale} size="lg" />
            </Cell>
          ))}
        </div>
        <h4 className="fa-gallery__sub">{zh ? '中、小尺寸' : 'Medium and small'}</h4>
        <div className="fa-gallery__grid">
          {fnTokens.map(({ a, tk, i }) => (
            <Cell key={tk} label={`${a}${i ? ` #${i + 1}` : ''}`}>
              <div className="fa-gallery__pair">
                <CardFace token={tk} ruleset={fnRuleset} locale={locale} size="md" />
                <CardFace token={tk} ruleset={fnRuleset} locale={locale} size="sm" />
              </div>
            </Cell>
          ))}
        </div>
      </section>

      {rulesets.map((rs) => {
        const tokens = DECKS[rs].slice(0, 24).map((c) => c.token);
        return (
          <div key={rs}>
            <Section title={`${zh ? '卡面' : 'Card faces'}：${t.rulesets[rs].name}`}>
              {tokens.map((tk) => (
                <Cell key={tk} label={tk}>
                  <CardFace token={tk} ruleset={rs} locale={locale} size="lg" />
                </Cell>
              ))}
            </Section>
            <Section title={`${zh ? '卡面（中、小）' : 'Card faces (md, sm)'}：${t.rulesets[rs].name}`}>
              {tokens.map((tk) => (
                <Cell key={tk} label={tk}>
                  <div className="fa-gallery__pair">
                    <CardFace token={tk} ruleset={rs} locale={locale} size="md" />
                    <CardFace token={tk} ruleset={rs} locale={locale} size="sm" />
                  </div>
                </Cell>
              ))}
            </Section>
            <Section title={`${zh ? '情報紙條（正面、背面）' : 'Intel strips (face up, face down)'}：${t.rulesets[rs].name}`}>
              {tokens.slice(0, 12).map((tk) => (
                <Cell key={tk} label={tk}>
                  <div className="fa-gallery__stack">
                    <IntelStrip token={tk} ruleset={rs} locale={locale} size="md" />
                    <IntelStrip token={tk} ruleset={rs} locale={locale} size="sm" />
                    <IntelStrip token={tk} ruleset={rs} locale={locale} size="md" faceDown mode={DECKS[rs].find((c) => c.token === tk)?.intel.mode} dir={DECKS[rs].find((c) => c.token === tk)?.intel.dir} />
                  </div>
                </Cell>
              ))}
            </Section>
          </div>
        );
      })}

      <Section title={zh ? '卡背與空紙條' : 'Card back and blank strip'}>
        {(['sm', 'md', 'lg'] as const).map((s) => (
          <Cell key={s} label={s}>
            <CardBack size={s} />
          </Cell>
        ))}
        <Cell label="strip null">
          <IntelStrip token={null} ruleset={rulesets[0]!} locale={locale} size="md" />
        </Cell>
      </Section>

      <Section title={zh ? '印章' : 'Stamps'}>
        {STAMP_KINDS.flatMap((k) =>
          (['zh-TW', 'en'] as const).map((l) => (
            <Cell key={`${k}-${l}`} label={`${k} / ${l}`}>
              <Stamp kind={k} locale={l} size={150} />
            </Cell>
          )),
        )}
      </Section>
    </div>
  );
}

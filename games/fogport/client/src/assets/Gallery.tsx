import type { ReactNode } from 'react';
import { CHARACTERS, CONTENT_TEXT, DECKS } from '@fogport/content';
import type { RulesetKey } from '@fogport/content';
import type { Locale } from '@platform/ui-kit';
import { CardBack, CardFace, IntelStrip } from './Card';
import { ICON_NAMES, Icon } from './icons';
import { ClassMark, FactionMark } from './marks';
import { FolderBack, Portrait } from './Portrait';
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

/** 全部資產一頁展示，用來截圖做色盲與對比檢查（A-06） */
export function AssetGallery(props: { locale: Locale; ruleset?: RulesetKey }) {
  const { locale, ruleset } = props;
  const zh = locale === 'zh-TW';
  const t = CONTENT_TEXT[locale];
  const rulesets: RulesetKey[] = ruleset ? [ruleset] : ['brisk', 'classic'];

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

      <Section title={zh ? '人物肖像' : 'Portraits'}>
        {CHARACTERS.map((c) => {
          const name = t.characters[c.id];
          return (
            <Cell key={c.id} label={`${c.id} ${name?.name ?? ''} ${name?.title ?? ''}`}>
              <Portrait id={c.id} size={128} title={name ? `${name.name}，${name.title}` : c.id} />
            </Cell>
          );
        })}
        <Cell label="dimmed">
          <Portrait id="h01" size={128} dimmed />
        </Cell>
        <Cell label="neutral">
          <Portrait id="unknown" size={128} />
        </Cell>
        <Cell label="FolderBack">
          <FolderBack size={128} />
        </Cell>
      </Section>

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

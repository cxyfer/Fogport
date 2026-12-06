import { CONTENT_TEXT, type Locale } from '@fogport/content';
import type { TableProps } from '@platform/ui-kit';
import { ClassMark, FactionMark, Icon } from './assets';

const SECTIONS = ['goal', 'turn', 'modes', 'response', 'rulesets', 'ui'] as const;

/** 規則速覽：完整規則在 docs/games/fogport/RULES.md */
export function RulesHelp({ locale, t }: { locale: Locale; t: TableProps['t'] }) {
  const c = CONTENT_TEXT[locale];
  return (
    <article className="fp-help">
      <h2>{t('fogport.help.title')}</h2>
      <div className="fp-help__legend" aria-hidden>
        <span>
          <FactionMark faction="tide" size={18} /> {c.factions.tide.name}
        </span>
        <span>
          <FactionMark faction="amber" size={18} /> {c.factions.amber.name}
        </span>
        <span>
          <FactionMark faction="drifter" size={18} /> {c.factions.drifter.name}
        </span>
        <span>
          <ClassMark cls="forgery" size={18} /> {c.classes.forgery}
        </span>
        <span>
          <Icon name="sealed" size={18} /> {c.modes.sealed}
        </span>
        <span>
          <Icon name="open" size={18} /> {c.modes.open}
        </span>
        <span>
          <Icon name="courier" size={18} /> {c.modes.courier}
        </span>
      </div>
      {SECTIONS.map((s) => (
        <section key={s}>
          <h3>{t(`fogport.help.${s}.title`)}</h3>
          <p>{t(`fogport.help.${s}.body`)}</p>
        </section>
      ))}
      <section>
        <h3>{t('fogport.label.hand')}</h3>
        <dl className="fp-help__cards">
          {Object.entries(c.actions).map(([id, a]) => (
            <div key={id}>
              <dt>{a.name}</dt>
              <dd>{a.text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}

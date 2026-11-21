import { mergeImpls, type SkillImpl, type SkillImplMap } from '../registry';
import { SKILLS_A } from './a-phase';
import { SKILLS_B } from './b-receive';
import { SKILLS_C } from './c-xmit';
import { SKILLS_D } from './d-fate';
import { SKILLS_E } from './e-modifier';
import { SKILLS_F } from './f-reaction';
import { SKILLS_G } from './g-actions';

// 合併 A–G 七個批次的 map；key（效果名）重複就丟錯。核心建立後不再修改。
export const SKILL_IMPLS = mergeImpls<SkillImpl>([SKILLS_A, SKILLS_B, SKILLS_C, SKILLS_D, SKILLS_E, SKILLS_F, SKILLS_G] as Array<Record<string, SkillImpl>>) as SkillImplMap;

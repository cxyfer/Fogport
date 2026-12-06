// 技能批次表（ENGINE_DESIGN §5.2）：技能 id → 批次。skills/OWNERS.md 與 registry.test 以此為準。
export type Batch = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export const BATCH_SKILLS: Record<Batch, string[]> = {
  A: ["c02.b1","c05.b2","c06.b1","c09.b2","c10.b1","c15.b1","c19.b2","c21.b1","c24.b2","c25.b1","c25.b2","c11.k1","c25.k1"],
  B: ["c05.b1","c06.b2","c10.b2","c12.b1","c12.b2","c14.b1","c16.b2","c20.b1","c05.k2","c07.k2","c12.k1","c12.k2","c13.k2","c13.k3","c14.k1","c15.k1","c18.k1","c18.k2","c20.k1","c23.k3"],
  C: ["c02.b2","c04.b1","c04.b2","c08.b2","c11.b2","c13.b2","c14.b2","c18.b2","c22.b1","c04.k1","c04.k2","c04.k3","c08.k1","c08.k3","c09.k2","c11.k3","c22.k2","c22.k3","c23.k1","c24.k1"],
  D: ["c07.b2","c21.b2","c01.k3","c06.k2","c10.k2","c10.k3","c11.k2","c14.k2","c14.k3","c15.k2","c16.k3","c17.k2","c19.k1","c21.k2","c24.k3"],
  E: ["c01.b1","c01.b2","c07.b1","c16.b1","c17.b2","c19.b1","c22.b2","c01.k2","c05.k3","c06.k3","c07.k1","c07.k3","c13.k1","c16.k1","c16.k2","c16.k4","c20.k2","c20.k3","c21.k3"],
  F: ["c08.b1","c11.b1","c17.b1","c18.b1","c23.b1","c24.b1","c01.k1","c02.k1","c05.k1","c08.k2","c12.k3","c17.k1","c17.k3","c21.k1","c22.k1","c23.k2","c24.k2"],
  G: ["c03.b1","c03.b2","c09.b1","c13.b1","c15.b2","c20.b2","c23.b2","c01.k4","c02.k2","c02.k3","c03.k1","c03.k2","c06.k1","c09.k1","c10.k1","c18.k3","c19.k2","c19.k3","c25.k2","c25.k3"],
};

export const BATCH_FILE: Record<Batch, string> = {
  A: 'skills/a-phase.ts',
  B: 'skills/b-receive.ts',
  C: 'skills/c-xmit.ts',
  D: 'skills/d-fate.ts',
  E: 'skills/e-modifier.ts',
  F: 'skills/f-reaction.ts',
  G: 'skills/g-actions.ts',
};

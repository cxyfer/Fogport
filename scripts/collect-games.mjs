// 把 packages/bundle/dist/<id>/ 收集到 dist/games/<id>/。
// dist/games 可以直接當 GAMES_DIR 掛載或複製到 game-platform 使用。
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'dist', 'games');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const dist = join(root, 'packages', 'bundle', 'dist');
if (existsSync(dist)) {
  for (const id of readdirSync(dist)) {
    if (existsSync(join(out, id))) throw new Error(`duplicate game package id: ${id}`);
    cpSync(join(dist, id), join(out, id), { recursive: true });
    console.log(`collected game package ${id} → dist/games/${id}`);
  }
}

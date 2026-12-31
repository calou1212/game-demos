/* One Line — 50 关生成脚本（清空棋盘）
 *
 * 目标：把盘面上所有箭头全部点掉。没有分数、没有进度条。
 * par = 求解器算出的最少步数，用于星级评定（打平 par = 三星）。
 *
 * 难度推进靠盘面本身：尺寸、箭头密度、链的分散程度。
 * 每关都必须满足两条硬约束：
 *   1. 可解（逆序构造天然保证，仍用求解器复核）
 *   2. 公平（贪心打法「每次点最长链」必须能用 par 步清完，
 *      否则只有精确最优解能过，普通玩家会被无故卡住）
 */
const fs = require('fs');
const path = require('path');
const E = require('../src/engine.js');
const G = require('../src/generator.js');

// 档位 = 每 5 关的候选盘面规格。
// 一档给多个尺寸候选，让 par 曲线去找能承接的盘面，而不是反过来
// （之前固定尺寸 + 强求 par 每关 +1，5x5 在 par=10 就顶死了，直接生成失败）。
// 实测各尺寸的 par 上限：5x5→13，6x6→14，6x7→15，7x7→17，7x8→22。
const TIERS = [
  { boxes: [[5, 5, 12], [5, 5, 13]], lock: 0.00 },                 // L1-5
  { boxes: [[5, 5, 14], [5, 5, 15]], lock: 0.00 },                 // L6-10
  { boxes: [[5, 5, 16], [6, 6, 16]], lock: 0.08 },                 // L11-15
  { boxes: [[6, 6, 18], [6, 6, 19]], lock: 0.10 },                 // L16-20
  { boxes: [[6, 6, 21], [6, 7, 23]], lock: 0.12 },                 // L21-25
  { boxes: [[6, 7, 25], [6, 7, 26]], lock: 0.12 },                 // L26-30
  { boxes: [[7, 7, 28], [7, 7, 29]], lock: 0.15 },                 // L31-35
  { boxes: [[7, 7, 31], [7, 8, 33]], lock: 0.15 },                 // L36-40
  { boxes: [[7, 8, 35], [7, 8, 36]], lock: 0.15 },                 // L41-45
  { boxes: [[7, 8, 38], [8, 8, 40]], lock: 0.18 },                 // L46-50
];

const TOTAL = 50;

/* 目标 par 曲线：从 5 步平滑升到 18 步。
 * 这条线才是难度本体，档位只是「用哪种尺寸去够到它」。 */
function targetPar(i) {
  return Math.round(5 + 13 * (i / (TOTAL - 1)));
}

/* 贪心（每次点最长链）清空需要几步 —— 用于公平性校验 */
function greedySteps(b, w, h) {
  const bb = b.slice();
  let n = 0;
  while (n < 200) {
    const mv = E.fireable(bb, w, h);
    if (!mv.length) break;
    let best = mv[0], bl = 0;
    for (const i of mv) {
      const c = E.chainOf(bb, w, h, i);
      if (c && c.length > bl) { bl = c.length; best = i; }
    }
    E.fire(bb, w, h, best);
    n++;
  }
  return E.remaining(bb) === 0 ? n : 999;
}

/* 最长链长度 —— 衡量「连锁爽感」，太短说明盘面碎 */
function longestChain(b, w, h) {
  let m = 0;
  for (const i of E.fireable(b, w, h)) {
    const c = E.chainOf(b, w, h, i);
    if (c && c.length > m) m = c.length;
  }
  return m;
}

/* 盘面的「链组数」：把同向且在一条线上相通的箭头归为一组。
 * 每组至少要一次点击才能清掉，所以这是步数的天然下界。
 * 若真实 par < 链组数，说明必有一步同时清掉了两个原本分离的组
 * （即「先清断点、让两段接成一条」的合并打法）。 */
function groupCount(b, w, h) {
  const seen = new Set();
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    if (!b[i] || seen.has(i)) continue;
    const d = E.dirOf(b[i]);
    const walk = (r0, c0, dr, dc) => {
      let r = r0 + dr, c = c0 + dc;
      while (r >= 0 && r < h && c >= 0 && c < w) {
        const j = r * w + c, v = b[j];
        if (v === 0) { r += dr; c += dc; continue; }
        if (E.dirOf(v) !== d) break;
        seen.add(j); r += dr; c += dc;
      }
    };
    seen.add(i);
    walk(E.row(w, i), E.col(w, i), -E.DR[d], -E.DC[d]);
    walk(E.row(w, i), E.col(w, i), E.DR[d], E.DC[d]);
    n++;
  }
  return n;
}

function tryGenerate(w, h, arrows, lock, seed, gapChance) {
  const b = G.generate({
    w, h, arrows,
    maxChain: 10, seed, gapChance, lockRatio: lock,
  });
  const cnt = b.filter(x => x).length;
  if (cnt < arrows * 0.8) return null;

  // 先跑便宜的贪心（毫秒级），用它做粗筛：
  // 贪心都清不完 → 直接弃用；贪心步数就是 par 的合法上界。
  const greedy = greedySteps(b, w, h);
  if (greedy > 200) return null;

  // 关键优化：贪心本身是一条合法解，所以真实 par <= greedy。
  // 只在这个上界内搜索，大盘面能省掉绝大部分 BFS 展开。
  const found = E.solveLimited(b, w, h, greedy, 120000);
  const par = found > 0 ? found : greedy;

  const groups = groupCount(b, w, h);
  // merge = 需要靠「合并」才能打平最优的步数，也就是真正的思考量
  const merge = groups - par;

  // 公平性硬闸门：预算将设成 greedy（见下方 slack 计算），所以贪心必须能过。
  // 这里再要求 par == greedy 或只差 1 步——差太多说明这盘靠运气，
  // 玩家即使认真想也很难摸到最优，那种盘面不能要。
  if (greedy - par > 1) return null;

  return { board: b, par, greedy, groups, merge, longest: longestChain(b, w, h) };
}

console.log('生成 50 关（清空棋盘 + 限步）…\n');
console.log('关   尺寸   箭头  锁  最长链 par  组数 合并 预算 贪心  种子');
console.log('─'.repeat(66));

const OUT_JSON = path.join(__dirname, '../data/levels.json');
const OUT_JS = path.join(__dirname, '../data/levels.js');

/* 每关完成就落盘。整批跑几十秒，万一中途被打断
 * （大盘面求解有 1s+ 的单次开销），已生成的关卡不会白跑。 */
function flush(list) {
  fs.writeFileSync(OUT_JSON, JSON.stringify(list, null, 0));
  fs.writeFileSync(OUT_JS, 'window.LEVELS=' + JSON.stringify(list) + ';');
}

// 每关最多试这么多种子。试太多会让大盘面档位单关耗时上百毫秒 × 200+，
// 整批拖到分钟级，既慢又容易被外部中断。


const levels = [];
for (let i = 0; i < TOTAL; i++) {
  const tier = TIERS[Math.floor(i / 5)];
  const prevPar = i > 0 ? levels[i - 1].par : 0;
  const want = Math.max(prevPar || 1, targetPar(i));   // 目标 par：曲线为准，且不倒退
  // 前段允许少量「不用合并」的关做缓冲，中后段强制要有合并
  const wantMerge = i < 5 ? 0 : (i < 12 ? 1 : 2);

  let best = null;
  // 遍历该档的尺寸候选 × 多种子 × 两档间隔
  // gapChance 越大，同向链中间越容易出现断点 → 合并空间越大
  for (const [w, h, arrows] of tier.boxes) {
    for (const gap of [0.45, 0.3, 0.15]) {
      for (let s = 1; s <= 10; s++) {
        const seed = (i + 1) * 7919 + s * 131 + w * 17 + h * 29;
        const r = tryGenerate(w, h, arrows, tier.lock, seed, gap);
        if (!r) continue;
        // 单调性：par 不许明显回退。允许等于上一关，但不许低于上一关，
        // 否则玩家会看到「第 29 关比第 28 关简单」这种曲线上的裂缝。
        if (r.par < prevPar) continue;
        // 不许断崖
        if (r.par > prevPar + 4) continue;
        // 合并要求：这一步就是难度本体，不满足直接弃
        if (r.merge < wantMerge) continue;

        // 主判据：离目标 par 多远；次判据：长链越长越好（连锁才有看头），
        // 再次：合并空间越大越值得留
        const cost = Math.abs(r.par - want) * 3 - r.longest * 0.5 - r.merge * 0.8;
        if (!best || cost < best.cost) {
          best = r; best.cost = cost; best.seed = seed;
          best.w = w; best.h = h; best.gap = gap;
        }
        if (r.par === want && r.merge >= wantMerge && r.longest >= 4) break;
      }
      if (best && best.par === want && best.merge >= wantMerge) break;
    }
    if (best && best.par === want && best.merge >= wantMerge) break;
  }

  if (!best) {
    console.error('✗ 第 ' + (i + 1) + ' 关生成失败（档位 ' + JSON.stringify(tier.boxes) +
      '，上关 par ' + prevPar + '，目标 ' + want + '，需合并 ' + wantMerge + '）');
    process.exit(1);
  }
  // 预算的定法：budget = greedy + slack。
  // 关键点——「每次点最长链」是最自然的玩家行为，它必须能过关，
  // 否则玩家明明在认真思考却莫名失败，这关就是不公平的。
  // 而 greedy 本身已经贴着 par（差 0~1 步），所以这个预算依然很紧：
  // 想拿三星还是要找到合并的那一步。
  // 新手保护：前 5 关多给 1 步。
  const slack = i < 5 ? 1 : 0;
  levels.push({
    id: i + 1,
    w: best.w, h: best.h,
    board: best.board,
    par: best.par,
    budget: best.greedy + slack,
    groups: best.groups,
    greedy: best.greedy,
    seed: best.seed,
  });
  flush(levels);
  console.log(
    String(i + 1).padStart(2) + '   ' +
    (best.w + 'x' + best.h).padEnd(6) +
    String(best.board.filter(x => x).length).padStart(4) + '  ' +
    String(E.lockedCount(best.board)).padStart(2) + '  ' +
    String(best.longest).padStart(6) + '  ' +
    String(best.par).padStart(3) + '  ' +
    String(best.groups).padStart(4) + '  ' +
    String(best.merge).padStart(4) + '  ' +
    String(best.greedy + slack).padStart(5) + '  ' +
    String(best.greedy).padStart(4) + '  ' +
    best.seed
  );
}

/* ── 质量校验 ── */
console.log('\n' + '─'.repeat(66));
const problems = [];
levels.forEach((L, i) => {
  if (L.greedy > 200) problems.push('L' + L.id + ' 贪心无法清空');
  if (L.greedy < L.par) problems.push('L' + L.id + ' par 大于贪心步数（不可能）');
  if (L.budget < L.greedy) problems.push('L' + L.id + ' 预算装不下贪心打法（不公平）');
  if (L.budget > L.par + 2) problems.push('L' + L.id + ' 预算余量过大');
  if (L.groups < L.par) problems.push('L' + L.id + ' 组数小于 par（合并步数算出负数）');
});

const pars = levels.map(l => l.par);
const merges = levels.map(l => l.groups - l.par);
console.log('par 曲线: ', pars.join(' '));
console.log('预算:     ', levels.map(l => l.budget).join(' '));
console.log('合并空间: ', merges.join(' '));
console.log('有合并的关: ' + merges.filter(m => m > 0).length + ' / ' + levels.length);
console.log('校验问题: ', problems.length ? problems.join('; ') : '无');

if (!problems.length) {
  flush(levels);
  const kb = (fs.statSync(OUT_JSON).size / 1024).toFixed(1);
  console.log('\n✓ 已写入 data/levels.json (' + kb + ' KB) 与 data/levels.js');
  console.log('  par 范围: ' + Math.min(...pars) + ' → ' + Math.max(...pars) + ' 步');
}
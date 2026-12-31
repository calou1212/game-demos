/* One Line — 核心逻辑（纯函数，浏览器与 Node 共用）
 * 编码: 0 空 / 1-4 普通箭头 / 5-8 锁定箭头
 *       1 上 2 右 3 下 4 左；+4 表示锁定
 */
(function (root) {
  'use strict';

  var DR = { 1: -1, 2: 0, 3: 1, 4: 0 };
  var DC = { 1: 0, 2: 1, 3: 0, 4: -1 };

  function row(w, i) { return (i / w) | 0; }
  function col(w, i) { return i % w; }

  /* 取出方向（忽略锁定状态） */
  function dirOf(v) { return v > 4 ? v - 4 : v; }
  /* 是否锁定：锁定箭头不能直接点击，但会被同向链带走 */
  function isLocked(v) { return v > 4; }

  /* ── 转向模式（turn）──────────────────────────────
   * 开关由关卡数据控制：lv.turn === true 时启用。
   * 规则：箭头沿自己指向前进
   *   · 空格   → 继续走
   *   · 同向   → 带走，继续
   *   · 异向   → 停下（挡住）
   *   · 边界   → 顺时针转 90° 继续
   * 因此一步能清多少要看「路径绕了多远」，不能一眼数出来。
   * 转向模式下所有箭头都能点（它总能飞出去）。
   */
  var turnMode = false;
  function setTurn(v) { turnMode = !!v; }
  function isTurn() { return turnMode; }

  /* 沿路径追踪，返回会被带走的格子序列 */
  function pathOf(board, w, h, i) {
    var v0 = board[i];
    if (!v0 || isLocked(v0)) return null;
    var d = dirOf(v0);
    if (!d) return null;
    var out = [i];
    var taken = {}; taken[i] = 1;
    var r = row(w, i), c = col(w, i);
    var guard = 0;
    var limit = (w + h) * 8 + 16;
    while (guard++ < limit) {
      var nr = r + DR[d], nc = c + DC[d];
      if (nr < 0 || nr >= h || nc < 0 || nc >= w) {
        var nd = d % 4 + 1;                 // 顺时针转 90°
        var tr = r + DR[nd], tc = c + DC[nd];
        if (tr < 0 || tr >= h || tc < 0 || tc >= w) break;  // 停在角落
        d = nd;
        continue;
      }
      var k = nr * w + nc, v = board[k];
      if (v === 0) { r = nr; c = nc; continue; }
      if (dirOf(v) !== d) break;            // 异向挡住
      if (taken[k]) break;                  // 绕回来了
      taken[k] = 1; out.push(k);
      r = nr; c = nc;
    }
    return out;
  }

  /* 该箭头前方是否完全畅通 —— 只有畅通才能被点击 */
  function pathClear(board, w, h, i) {
    var d = dirOf(board[i]);
    if (!d) return false;
    var r = row(w, i), c = col(w, i);
    var dr = DR[d], dc = DC[d];
    r += dr; c += dc;
    while (r >= 0 && r < h && c >= 0 && c < w) {
      if (board[r * w + c] !== 0) return false;
      r += dr; c += dc;
    }
    return true;
  }

  /* 能否直接点击：未锁定 + 前方畅通
   * 转向模式也保留「前方必须畅通」——否则所有箭头都能点，
   * 一条链横扫全场，反而没有决策（实测：全部可点时 opt 掉到 2 步）。
   * 保留这条限制后，转向的意义变成：飞到头还能拐个弯继续扫，
   * 所以「先清哪个挡路的」才真正影响后面一条链能吃多长。 */
  function canFire(board, w, h, i) {
    var v = board[i];
    if (!v) return false;
    if (isLocked(v)) return false;
    return pathClear(board, w, h, i);
  }

  /* 沿 i 的反方向回溯，返回该链会依次飞出的所有格子下标
   * 锁定箭头可以作为「跟随者」被带走，但不能作为链头 */
  function chainOf(board, w, h, i) {
    var v = board[i];
    if (!v || !canFire(board, w, h, i)) return null;
    if (turnMode) return pathOf(board, w, h, i);
    var d = dirOf(v);
    var out = [i];
    var r = row(w, i) - DR[d];
    var c = col(w, i) - DC[d];
    while (r >= 0 && r < h && c >= 0 && c < w) {
      var nv = board[r * w + c];
      if (nv === 0) { r -= DR[d]; c -= DC[d]; continue; }
      if (dirOf(nv) !== d) break;      // 方向不同则断开
      out.push(r * w + c);             // 同向即跟随（锁定也会被带走）
      r -= DR[d]; c -= DC[d];
    }
    return out;
  }

  /* 执行一次点击，返回被清除的格子数组（原地修改 board） */
  function fire(board, w, h, i) {
    var chain = chainOf(board, w, h, i);
    if (!chain) return null;
    for (var k = 0; k < chain.length; k++) board[chain[k]] = 0;
    return chain;
  }

  function fireable(board, w, h) {
    var out = [];
    for (var i = 0; i < board.length; i++) {
      if (canFire(board, w, h, i)) out.push(i);
    }
    return out;
  }

  function remaining(board) {
    var n = 0;
    for (var i = 0; i < board.length; i++) if (board[i]) n++;
    return n;
  }

  function lockedCount(board) {
    var n = 0;
    for (var i = 0; i < board.length; i++) if (isLocked(board[i])) n++;
    return n;
  }

  function key(board) { return board.join(','); }

  /* ── 求解器：BFS 最少点击次数
   * 返回 >=0 表示最优步数；-1 表示确证无解；-2 表示搜索预算耗尽（未知） */
  function solveEx(board, w, h, budget) {
    budget = budget || 300000;
    var start = board.slice();
    if (remaining(start) === 0) return 0;
    var seen = new Set([key(start)]);
    var frontier = [{ b: start, n: 0 }];
    var explored = 0;
    while (frontier.length) {
      var next = [];
      for (var f = 0; f < frontier.length; f++) {
        var node = frontier[f];
        var moves = fireable(node.b, w, h);
        for (var m = 0; m < moves.length; m++) {
          var nb = node.b.slice();
          fire(nb, w, h, moves[m]);
          var k = key(nb);
          if (seen.has(k)) continue;
          seen.add(k);
          explored++;
          if (explored > budget) return -2;   // 预算耗尽：不等于无解
          if (remaining(nb) === 0) return node.n + 1;
          next.push({ b: nb, n: node.n + 1 });
        }
      }
      frontier = next;
      if (!frontier.length) break;
    }
    return -1;    // 搜索完全展开仍无解 → 确证死局
  }

  /* 兼容旧接口：无解与预算耗尽都返回 -1 */
  function solve(board, w, h, budget) {
    var r = solveEx(board, w, h, budget);
    return r < 0 ? -1 : r;
  }

  /* 逐层 BFS，但最多只搜到 maxDepth 层，且节点数受预算限制。
   * 快速返回：<=0 表示在 maxDepth 内无解（不区分真的无解还是被截断，
   * 调用方用贪心步数作上界，因此不会漏掉真实最优值）。
   * 大盘面（7x8）上比 solveEx 快一个数量级。 */
  function solveLimited(board, w, h, maxDepth, budget) {
    budget = budget || 200000;
    var start = board.slice();
    if (remaining(start) === 0) return 0;
    var seen = new Set([key(start)]);
    var frontier = [start];
    var explored = 0;
    for (var depth = 1; depth <= maxDepth; depth++) {
      var next = [];
      for (var f = 0; f < frontier.length; f++) {
        var moves = fireable(frontier[f], w, h);
        for (var m = 0; m < moves.length; m++) {
          var nb = frontier[f].slice();
          fire(nb, w, h, moves[m]);
          var k = key(nb);
          if (seen.has(k)) continue;
          seen.add(k);
          if (++explored > budget) return -3;
          if (remaining(nb) === 0) return depth;
          next.push(nb);
        }
      }
      if (!next.length) return -1;      // 搜索空间耗尽 → 确实无解
      frontier = next;
    }
    return -3;                          // 超出深度上限
  }

  /* 统计在给定步数内能否清空（用于难度评估） */
  function solvableWithin(board, w, h, limit) {
    var s = solve(board, w, h, 200000);
    return s >= 0 && s <= limit;
  }

  /* ── 目标型关卡（Goal Mode）────────────────────────────────
   * 欧美休闲标准结构：不是"清空棋盘"，而是"在有限步数内拿到目标分数"。
   * 链长 L 的得分 f(L) = L(L+1)/2   （三角数，鼓励长链而非多次短链）
   *   1→1  2→3  3→6  4→10  5→15  6→21  7→28
   * 这样"一条 5 连"=15 分，需要 15 次单点才能等价，长链优势被放大。
   */
  function scoreOf(len) { return len * (len + 1) / 2; }

  /* 求解目标分：返回达成 goal 所需的最少步数；-1 表示无法达成；-2 预算耗尽
   * 用带剪枝的 DFS + 记忆化（比 BFS 省内存，且我们只关心"能否在 N 步内"） */
  function solveGoal(board, w, h, goal, maxSteps, budget) {
    budget = budget || 400000;
    maxSteps = maxSteps || 60;
    var nodes = 0;
    var memo = new Map();
    var over = false;
    var best = -1;   // 已知最少的步数

    function go(b, steps, score) {
      if (score >= goal) return steps;
      if (steps >= maxSteps) return Infinity;
      if (++nodes > budget) { over = true; return Infinity; }
      if (best >= 0 && steps >= best) return Infinity;
      var k = b.join(',') + '|' + (goal - score);
      if (memo.has(k)) return memo.get(k) + steps;

      var mv = fireable(b, w, h);
      if (!mv.length) { memo.set(k, Infinity); return Infinity; }

      var res = Infinity;
      for (var m = 0; m < mv.length; m++) {
        var c = chainOf(b, w, h, mv[m]);
        var nb = b.slice();
        fire(nb, w, h, mv[m]);
        var r = go(nb, steps + 1, score + scoreOf(c.length));
        if (r < res) res = r;
        if (res === steps + 1) break;      // 已是最优，无需再试
      }
      memo.set(k, res === Infinity ? Infinity : res - steps);
      if (res < Infinity && (best < 0 || res < best)) best = res;
      return res;
    }

    var r = go(board.slice(), 0, 0);
    if (r < Infinity) return r;
    return over ? -2 : -1;
  }

  /* 盘面在无步数限制下的最高可得总分（用贪心近似，仅用于定目标值） */
  function reachScore(board, w, h) {
    var b = board.slice(), s = 0, guard = 0;
    while (remaining(b) > 0 && guard++ < 500) {
      var mv = fireable(b, w, h);
      if (!mv.length) break;
      var pick = mv[0], bl = 0;
      for (var m = 0; m < mv.length; m++) {
        var c = chainOf(b, w, h, mv[m]);
        if (c && c.length > bl) { bl = c.length; pick = mv[m]; }
      }
      s += scoreOf(chainOf(b, w, h, pick).length);
      fire(b, w, h, pick);
    }
    return s;
  }

  var api = {
    DR: DR, DC: DC,
    dirOf: dirOf, isLocked: isLocked,
    pathClear: pathClear, canFire: canFire, chainOf: chainOf, fire: fire,
    fireable: fireable, remaining: remaining, lockedCount: lockedCount,
    solve: solve, solveEx: solveEx, solveLimited: solveLimited,
    solvableWithin: solvableWithin, key: key,
    scoreOf: scoreOf, solveGoal: solveGoal, reachScore: reachScore,
    setTurn: setTurn, isTurn: isTurn, pathOf: pathOf,
    row: function (w, i) { return row(w, i); },
    col: function (w, i) { return col(w, i); }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OneLine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
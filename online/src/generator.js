/* One Line — 关卡生成器
 * 逆序构造法：从空盘反复"插入一条链"，插入时保证该链前方畅通。
 * 插入顺序的逆序即为一条合法解，因此生成的关卡必然可解。
 *
 * 锁定箭头：在「已知解」上做增量验证 —— 只接受不破坏该解的锁定位置，
 * 因此锁定后的盘面在数学上仍然可解，不会产生死局。
 */
(function (root) {
  'use strict';
  var E = root.OneLine || require('./engine.js');

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* 插入一条链，返回该链占用的格子（头部在前） */
  function insertChain(board, w, h, rnd, opt) {
    var d = 1 + ((rnd() * 4) | 0);
    var maxLen = opt.maxChain || 5;
    var gapChance = opt.gapChance === undefined ? 0.25 : opt.gapChance;

    var heads = [];
    for (var r = 0; r < h; r++) {
      for (var c = 0; c < w; c++) {
        if (board[r * w + c] !== 0) continue;
        var rr = r + E.DR[d], cc = c + E.DC[d], ok = true;
        while (rr >= 0 && rr < h && cc >= 0 && cc < w) {
          if (board[rr * w + cc] !== 0) { ok = false; break; }
          rr += E.DR[d]; cc += E.DC[d];
        }
        if (ok) heads.push([r, c]);
      }
    }
    if (!heads.length) return null;

    var pick = heads[(rnd() * heads.length) | 0];
    var r2 = pick[0], c2 = pick[1];
    var cells = [];
    var len = 1 + ((rnd() * maxLen) | 0);
    for (var step = 0; step < len; step++) {
      if (r2 < 0 || r2 >= h || c2 < 0 || c2 >= w) break;
      var i = r2 * w + c2;
      if (board[i] !== 0) break;
      if (step > 0 && rnd() < gapChance) { /* 留空，继续向内 */ }
      else { board[i] = d; cells.push(i); }
      if (step > 0 && rnd() < 0.15) break;
      r2 -= E.DR[d]; c2 -= E.DC[d];
    }
    return cells.length ? cells : null;
  }

  /* 按已知解（链的逆序）模拟一遍，验证每一步都能成功发射
   * 关键：锁定箭头会切断链条，因此只接受"不影响任何链头可达性"的锁定 */
  function solutionValid(board, w, h, chains) {
    var b = board.slice();
    for (var k = chains.length - 1; k >= 0; k--) {
      var chain = chains[k];
      var head = -1;
      for (var j = 0; j < chain.length; j++) {
        if (b[chain[j]]) { head = chain[j]; break; }
      }
      if (head < 0) continue;
      if (!E.canFire(b, w, h, head)) return false;
      var fired = E.fire(b, w, h, head);
      if (!fired) return false;
      // 链上剩余成员必须被一并带走
      for (var m = 0; m < chain.length; m++) {
        if (b[chain[m]] !== 0) return false;
      }
    }
    return E.remaining(b) === 0;
  }

  /* 更严格的检查：任何时刻都不能出现「无路可走但盘面未清空」 */
  function neverStuck(board, w, h, chains) {
    var b = board.slice();
    for (var k = chains.length - 1; k >= 0; k--) {
      var chain = chains[k];
      var head = -1;
      for (var j = 0; j < chain.length; j++) {
        if (b[chain[j]]) { head = chain[j]; break; }
      }
      if (head < 0) continue;
      if (!E.canFire(b, w, h, head)) return false;
      E.fire(b, w, h, head);
      if (E.remaining(b) > 0 && E.fireable(b, w, h).length === 0) return false;
    }
    return E.remaining(b) === 0;
  }

  function generate(opts) {
    var w = opts.w, h = opts.h;
    var rnd = mulberry32(opts.seed);
    var board = new Array(w * h).fill(0);
    var target = opts.arrows;
    var total = 0, guard = 0;
    var chains = [];

    while (total < target && guard++ < target * 40) {
      var cells = insertChain(board, w, h, rnd, opts);
      if (cells) { chains.push(cells); total += cells.length; }
    }

    if (opts.lockRatio > 0 && chains.length) {
      // 候选：只取「链尾」 —— 链尾后面没有同向成员，锁它不会切断自己的链
      var cands = [];
      for (var k = 0; k < chains.length; k++) {
        var ch = chains[k];
        if (ch.length >= 2) cands.push(ch[ch.length - 1]);
      }
      for (var a = cands.length - 1; a > 0; a--) {
        var bIdx = (rnd() * (a + 1)) | 0;
        var tmp = cands[a]; cands[a] = cands[bIdx]; cands[bIdx] = tmp;
      }

      var want = Math.max(1, Math.round(cands.length * opts.lockRatio));
      var applied = 0;
      for (var n = 0; n < cands.length && applied < want; n++) {
        var idx = cands[n];
        if (!board[idx] || board[idx] > 4) continue;
        var orig = board[idx];
        board[idx] = orig + 4;
        if (neverStuck(board, w, h, chains)) {
          applied++;
        } else {
          board[idx] = orig;
        }
      }
    }

    return board;
  }

  var api = { generate: generate, solutionValid: solutionValid, neverStuck: neverStuck, mulberry32: mulberry32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OneLineGen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
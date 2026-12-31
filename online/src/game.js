/* One Line — 游戏主逻辑 */
(function () {
  'use strict';
  const E = window.OneLine;
  const LEVELS = window.LEVELS;
  const SFX = window.OneLineAudio;
  const MAX_HINT = 3;

  const $ = s => document.querySelector(s);
  const el = {
    board: $('#board'), stage: $('#stage'),
    left: $('#leftValue'), move: $('#moveValue'), par: $('#parValue'),
    lvNo: $('#lvNo'),
    float: $('#float'),
    hintCount: $('#hintCount'),
    panelWin: $('#panelWin'), panelLevels: $('#panelLevels'),
    winTitle: $('#winTitle'), winDesc: $('#winDesc'),
    levelGrid: $('#levelGrid'), tutorial: $('#tutorial')
  };

  const DIR_ANGLE = { 1: 0, 2: 90, 3: 180, 4: 270 };
  const DIR_COLOR = { 1: 'var(--d1)', 2: 'var(--d2)', 3: 'var(--d3)', 4: 'var(--d4)' };

  const state = {
    index: 0,        // 当前关卡下标
    board: [],       // 工作棋盘
    origin: [],      // 初始棋盘，用于撤销/重来
    w: 5, h: 5,
    par: 0,          // 最优步数（三星线）
    budget: 0,       // 步数上限（超过即失败）
    moves: 0, hints: MAX_HINT,
    busy: false,
    history: [],     // 每步之前的棋盘
    stars: {},       // { levelId: 1..3 }
    tutDone: false
  };

  /* ── 存档 ── */
  const SAVE_KEY = 'oneline.save.v1';
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
      if (s.stars) state.stars = s.stars;
      if (s.tutDone) state.tutDone = s.tutDone;
    } catch (e) {}
  }
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        stars: state.stars, tutDone: state.tutDone
      }));
    } catch (e) {}
  }

  /* ── 箭头 ── */
  // 纯箭头造型，不铺方块底：可点=方向色，不可点=灰
  // 方向旋转必须放在内层 svg 上：外层 .arw 的 transform 被 readyPulse / fly
  // 两套动画占用，写在外层会被动画整体覆盖，导致所有可点箭头都朝上。
  function arrowSVG(dir, color) {
    return `<div class="arw">
      <svg viewBox="0 0 24 24" fill="none" style="transform:rotate(${DIR_ANGLE[dir]}deg)">
        <path d="M12 3.2 L12 20.4" stroke="${color}" stroke-width="3.1" stroke-linecap="round"/>
        <path d="M5.6 9.6 L12 3.2 L18.4 9.6" stroke="${color}" stroke-width="3.1"
              stroke-linecap="round" stroke-linejoin="round"/>
      </svg></div>`;
  }

  const LOCK_SVG = '<span class="lockdot"><svg viewBox="0 0 12 12" fill="none">' +
    '<rect x="2.2" y="5.2" width="7.6" height="5.4" rx="1.5" fill="#BA7517"/>' +
    '<path d="M4.1 5.2V3.9a1.9 1.9 0 013.8 0v1.3" stroke="#BA7517" stroke-width="1.4"/>' +
    '</svg></span>';

  /* ── 渲染 ── */
  function renderBoard() {
    const { w, h, board } = state;
    // 分别算宽高能容纳的格子边长，取较小值才能保证正方形
    const availW = el.stage.clientWidth - 32;
    const availH = el.stage.clientHeight - 16;
    const size = Math.floor(Math.min(availW / w, availH / h, 104));
    const pad = Math.round(size * 0.1);

    el.board.style.gridTemplateColumns = `repeat(${w}, ${size}px)`;
    el.board.style.gridTemplateRows = `repeat(${h}, ${size}px)`;
    el.board.innerHTML = '';
    el.board.style.width = size * w + 'px';

    for (let i = 0; i < w * h; i++) {
      const d = board[i];
      const c = document.createElement('div');
      c.className = 'cell';
      c.dataset.i = i;
      c.style.width = size + 'px';
      c.style.height = size + 'px';
      c.style.padding = pad + 'px';
      if (d) {
        const ready = E.canFire(board, w, h, i);
        const base = E.dirOf(d);
        c.classList.add(ready ? 'ready' : 'dead');
        if (E.isLocked(d)) c.classList.add('locked');
        // 可点 = 方向色；不可点 = 灰
        c.innerHTML = arrowSVG(base, ready ? DIR_COLOR[base] : '#B9B4AA') +
          (E.isLocked(d) ? LOCK_SVG : '');
      }
      el.board.appendChild(c);
    }
  }

  function refreshHUD() {
    el.left.textContent = E.remaining(state.board);
    el.move.textContent = state.moves;
    if (el.par) el.par.textContent = ' / ' + state.budget;
    if (el.lvNo) el.lvNo.textContent = (state.index + 1) + '/' + LEVELS.length;
    // 只剩最后一步时数字变红，给一个明确的紧迫信号
    el.move.classList.toggle('warn', state.budget - state.moves <= 1);
    el.hintCount.textContent = state.hints;
  }

  function updateReadyStates() {
    const { w, h, board } = state;
    el.board.querySelectorAll('.cell').forEach(c => {
      const i = +c.dataset.i;
      if (!board[i]) return;
      const d = board[i];
      const base = E.dirOf(d);
      const ready = E.canFire(board, w, h, i);
      c.classList.toggle('ready', ready);
      c.classList.toggle('dead', !ready);
      c.classList.toggle('locked', E.isLocked(d));
      c.innerHTML = arrowSVG(base, ready ? DIR_COLOR[base] : '#B9B4AA') +
        (E.isLocked(d) ? LOCK_SVG : '');
    });
  }

  /* ── 载入关卡 ── */
  function resetNextBtn() {
    const n = $('#btnNext');
    if (!n) return;
    // 最后一关没有"下一关"可去，按钮如实说明去选关
    n.textContent = state.index >= LEVELS.length - 1 ? '返回选关' : '下一关';
  }

  // 卡死时主按钮改为"再试一次"
  function markRetryBtn() {
    const n = $('#btnNext');
    if (n) n.textContent = '再试一次';
  }

  function loadLevel(index) {
    state.index = index;
    const lv = LEVELS[index];
    state.w = lv.w; state.h = lv.h;
    state.par = lv.par;
    state.budget = lv.budget;
    // 转向模式：链撞到边界会顺时针拐 90° 继续飞
    if (E.setTurn) E.setTurn(!!lv.turn);
    state.origin = lv.board.slice();
    state.board = lv.board.slice();
    state.moves = 0; state.hints = MAX_HINT;
    state.history = []; state.busy = false;
    el.panelWin.classList.remove('on');
    el.panelWin.classList.remove('fail');
    el.panelLevels.classList.remove('on');
    renderBoard();
    refreshHUD();
  }

  /* ── 点击处理（核心：连锁接力） ── */
  function onCellClick(i) {
    if (state.busy) return;
    const { w, h, board } = state;
    if (!board[i]) return;                 // 空格：忽略
    const chain = E.chainOf(board, w, h, i);
    if (!chain) {
      // 前方被挡：轻推一下，说明"为什么点了没反应"
      SFX.block();
      const cell = el.board.querySelector(`.cell[data-i="${i}"]`);
      if (cell) {
        cell.style.transition = 'transform .1s';
        cell.style.transform = 'translateX(3px)';
        setTimeout(() => { cell.style.transform = 'translateX(0)'; }, 90);
      }
      return;
    }

    state.busy = true;
    state.history.push(board.slice());
    state.moves++;
    refreshHUD();

    // 逐节接力飞出的动画
    const stepDelay = 55;
    // 转向模式下，链会在中途拐弯，所以每个格子的飞出方向要单独算：
    // 看它「前一个格子」到它自己的位移方向，就是它该往哪飞。
    const dirAt = new Array(chain.length).fill(0);
    for (let k = 0; k < chain.length; k++) {
      if (k === 0) {
        dirAt[k] = E.dirOf(board[chain[0]]);
      } else {
        const a = chain[k - 1], b = chain[k];
        const ra = (a / w) | 0, ca = a % w;
        const rb = (b / w) | 0, cb = b % w;
        const dr = rb - ra, dc = cb - ca;
        if (dr < 0) dirAt[k] = 1;
        else if (dc > 0) dirAt[k] = 2;
        else if (dr > 0) dirAt[k] = 3;
        else if (dc < 0) dirAt[k] = 4;
        else dirAt[k] = E.dirOf(board[b]);
      }
    }

    chain.forEach((ci, k) => {
      setTimeout(() => {
        const cell = el.board.querySelector(`.cell[data-i="${ci}"]`);
        if (!cell) return;
        // 飞行距离：飞出棋盘外
        const dist = 1.35 * Math.max(w, h);
        const d = dirAt[k];
        const fx = E.DC[d] * dist * cell.offsetWidth;
        const fy = E.DR[d] * dist * cell.offsetHeight;
        cell.style.setProperty('--fx', fx + 'px');
        cell.style.setProperty('--fy', fy + 'px');
        cell.classList.remove('ready', 'dead');
        cell.classList.add('fly');
        board[ci] = 0;
        SFX.fire(k);            // 音高随链上序号上行
      }, k * stepDelay);
    });

    const total = chain.length * stepDelay + 340;
    setTimeout(() => {
      chain.forEach(ci => {
        const cell = el.board.querySelector(`.cell[data-i="${ci}"]`);
        if (cell) { cell.innerHTML = ''; cell.className = 'cell'; }
      });

      // 连锁反馈：链越长越显眼
      if (chain.length >= 4) showFloat(`一条线 ×${chain.length}`);
      else if (chain.length >= 2) showFloat(`连锁 ×${chain.length}`);

      SFX.combo(chain.length);
      updateReadyStates();
      refreshHUD();
      state.busy = false;

      // 判定顺序：先看是否清完（通关），再看是不是已经没救了
      if (E.remaining(board) === 0) onWin();
      else if (E.fireable(board, w, h).length === 0) onStuck();
      else if (state.moves >= state.budget) onOutOfMoves();
    }, total);
  }

  function showFloat(text) {
    const f = el.float;
    f.textContent = text;
    f.style.left = '50%';
    f.style.top = '46%';
    f.style.transform = 'translateX(-50%)';
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
  }

  /* ── 结算 ── */
  // 三星 = 打平最优解；二星 = 多 1~2 步；一星 = 更多
  function starsFor(moves, par) {
    if (moves <= par) return 3;
    if (moves <= par + 2) return 2;
    return 1;
  }

  function onWin() {
    const earned = starsFor(state.moves, state.par);
    const id = LEVELS[state.index].id;
    if (!state.stars[id] || state.stars[id] < earned) state.stars[id] = earned;
    save();
    SFX.win();

    el.winTitle.textContent = earned === 3 ? '完美通关' : '通过';
    el.winDesc.textContent = `${state.moves} 步完成　最优 ${state.par} 步`;
    el.panelWin.classList.remove('fail');
    const starBox = el.panelWin.querySelector('.stars');
    if (starBox) starBox.style.display = '';
    const replay = $('#btnReplay');
    if (replay) replay.style.display = '';
    resetNextBtn();
    el.panelWin.querySelectorAll('.star').forEach((s, k) => {
      s.classList.toggle('on', k < earned);
    });
    el.panelWin.classList.add('on');
    el.panelWin.querySelectorAll('.star').forEach((s, k) => {
      if (k < earned) {
        setTimeout(() => {
          s.style.transform = 'scale(1.25)';
          setTimeout(() => s.style.transform = 'scale(1)', 160);
        }, k * 140);
      }
    });
  }

  // 失败共用的结算样式：不显示星星，主按钮变"再试一次"
  function failPanel(title, desc) {
    SFX.block();
    el.winTitle.textContent = title;
    el.winDesc.textContent = desc;
    // 三颗灰星会被误读成"零星通关"，失败时直接藏掉
    const starBox = el.panelWin.querySelector('.stars');
    if (starBox) starBox.style.display = 'none';
    // 主按钮已是"再试一次"，副按钮隐藏，避免两个按钮功能重复
    const replay = $('#btnReplay');
    if (replay) replay.style.display = 'none';
    markRetryBtn();
    el.panelWin.classList.add('fail');
    el.panelWin.classList.add('on');
  }

  // 步数用完：还差几个没清掉
  function onOutOfMoves() {
    const left = E.remaining(state.board);
    const total = state.origin.filter(x => x).length;
    // 剩下的一大半都没清掉 → 问题出在没找长链，而不是没找到合并点
    const tip = left > total * 0.5
      ? '点之前先看哪条链最长，一次带走的越多越省步'
      : '再差一点了，试试先清掉挡在中间的那个箭头，让两段接成一条';
    failPanel('步数用完了',
      `还剩 ${left} 个箭头没清掉。这关最少 ${state.par} 步能全清，${tip}`);
  }

  // 卡死：还有箭头但无路可走（合并没做出来就会这样）
  function onStuck() {
    failPanel('走不动了',
      `还剩 ${E.remaining(state.board)} 个箭头互相堵死了，倒回去换个顺序试试`);
  }

  /* ── 关卡选择：全部关卡自由选择，不做解锁限制 ── */
  function openLevels() {
    el.levelGrid.innerHTML = '';
    LEVELS.forEach((lv, k) => {
      const b = document.createElement('button');
      const id = lv.id;
      const s = state.stars[id] || 0;
      b.className = 'lv' + (s ? ' done' : '') + (k === state.index ? ' current' : '');
      b.textContent = id;
      if (s) {
        const box = document.createElement('span');
        box.className = 's';
        for (let q = 0; q < 3; q++) {
          const dot = document.createElement('i');
          if (q < s) dot.className = 'on';
          box.appendChild(dot);
        }
        b.appendChild(box);
      }
      b.onclick = () => loadLevel(k);
      el.levelGrid.appendChild(b);
    });
    el.panelLevels.classList.add('on');
    // 打开时把当前关滚进视野
    requestAnimationFrame(() => {
      const cur = el.levelGrid.querySelector('.lv.current');
      if (cur) cur.scrollIntoView({ block: 'nearest' });
    });
  }

  /* ── 教学：三步讲清"链" ── */
  const TUT = [
    { t: '点击箭头，让它飞出去', d: '箭头朝自己指的方向飞。前方不能有其他箭头挡路，被挡住的箭头是灰的。' },
    { t: '同向箭头会接力', d: '飞行路线上遇到同向的箭头，会把它一起带走，一路连下去。' },
    { t: '撞到边缘会拐弯', d: '飞到棋盘边缘时，箭头顺时针拐 90° 继续飞。所以一步能清多少，得看这条路线绕了多远——先在心里跟着走一遍。' }
  ];
  let tutStep = 0;

  function renderTutorial() {
    const step = TUT[tutStep];
    $('#tutTitle').textContent = step.t;
    $('#tutText').textContent = step.d;
    const dots = el.tutorial.querySelectorAll('.dots i');
    dots.forEach((d, k) => d.classList.toggle('on', k === tutStep));

    const demo = $('#demoBox');
    const size = 50, gap = 4;
    demo.innerHTML = '';

    // 第三屏演示"撞到边缘拐弯"：底行 ←←← 飞到底、撞左墙、拐上，
    // 接住左列两个 ↑。用 3×3 就够，不用再拉宽。
    const pattern = tutStep === 0
      ? [[0, 0, 0], [0, 2, 0], [0, 0, 0]]                    // 单个箭头
      : tutStep === 1
        ? [[0, 0, 0], [2, 2, 2], [0, 0, 0]]                  // 同向一排
        : [[1, 0, 0], [1, 0, 0], [4, 4, 4]];                 // 拐弯

    const cols = pattern[0].length;
    demo.style.display = 'grid';
    demo.style.gridTemplateColumns = `repeat(${cols}, ${size}px)`;
    demo.style.gap = gap + 'px';

    pattern.forEach((row, r) => row.forEach((d, c) => {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.style.width = cell.style.height = size + 'px';
      // 演示区用极浅的圆角方格标出网格，否则箭头看着像浮在半空
      cell.style.borderRadius = '10px';
      cell.style.background = 'rgba(0,0,0,.028)';
      if (d) {
        cell.innerHTML = arrowSVG(d, DIR_COLOR[d]);
        cell.style.padding = '9px';
        // 第三屏：底行最左那个 ← 是起手点，高亮它
        if (tutStep === 2 && r === 2 && c === 0) {
          cell.style.animation = 'readyPulse 1.8s ease-in-out infinite';
        }
        if (tutStep === 1 && r === 1) {
          cell.style.animation = `readyPulse 1.8s ease-in-out ${c * 0.18}s infinite`;
        }
      }
      demo.appendChild(cell);
    }));
  }

  function nextTutorial() {
    tutStep++;
    if (tutStep >= TUT.length) {
      el.tutorial.classList.remove('on');
      state.tutDone = true;
      save();
      return;
    }
    renderTutorial();
  }

  /* ── 事件绑定 ── */
  // 浏览器策略：首次交互后才允许出声
  const unlockAudio = () => {
    SFX.unlock();
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  // 静音开关（状态持久化）
  const MUTE_KEY = 'oneline.mute';
  const muteIcon = $('#muteIcon');
  function applyMute(m) {
    SFX.setMuted(m);
    muteIcon.style.opacity = m ? '.35' : '1';
    const cross = muteIcon.querySelector('.cross');
    if (m && !cross) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('class', 'cross');
      l.setAttribute('x1', '3'); l.setAttribute('y1', '3');
      l.setAttribute('x2', '21'); l.setAttribute('y2', '21');
      l.setAttribute('stroke', 'currentColor');
      l.setAttribute('stroke-width', '1.8');
      l.setAttribute('stroke-linecap', 'round');
      muteIcon.appendChild(l);
    } else if (!m && cross) {
      cross.remove();
    }
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) {}
  }
  applyMute(localStorage.getItem(MUTE_KEY) === '1');

  $('#btnMute').onclick = () => {
    applyMute(!SFX.isMuted());
    if (!SFX.isMuted()) SFX.tap();
  };

  el.board.addEventListener('click', ev => {
    const cell = ev.target.closest('.cell');
    if (!cell) return;
    onCellClick(+cell.dataset.i);
  });

  $('#btnRestart').onclick = () => loadLevel(state.index);

  $('#btnUndo').onclick = () => {
    if (state.busy || !state.history.length) return;
    state.board = state.history.pop();
    state.moves = Math.max(0, state.moves - 1);
    el.panelWin.classList.remove('on');
    resetNextBtn();
    renderBoard();
    refreshHUD();
    SFX.undo();
  };

  $('#btnHint').onclick = () => {
    if (state.busy || state.hints <= 0) return;
    const moves = E.fireable(state.board, state.w, state.h);
    if (!moves.length) return;
    // 提示：优先给最长链的链头
    let best = moves[0], bestLen = 0;
    moves.forEach(m => {
      const ch = E.chainOf(state.board, state.w, state.h, m);
      if (ch && ch.length > bestLen) { bestLen = ch.length; best = m; }
    });
    state.hints--;
    refreshHUD();
    SFX.tap();
    const cell = el.board.querySelector(`.cell[data-i="${best}"]`);
    if (cell) {
      cell.style.transition = 'transform .2s';
      cell.style.transform = 'scale(1.16)';
      setTimeout(() => { cell.style.transform = 'scale(1)'; }, 320);
      showFloat(bestLen > 1 ? `这里能连 ${bestLen} 个` : '点这里');
    }
  };

  $('#btnBack').onclick = openLevels;
  $('#btnCloseLevels').onclick = () => el.panelLevels.classList.remove('on');
  $('#btnNext').onclick = () => {
    // 卡死时这个按钮是"再试一次"
    if ($('#btnNext').textContent === '再试一次') {
      resetNextBtn();
      loadLevel(state.index);
      return;
    }
    if (state.index + 1 < LEVELS.length) loadLevel(state.index + 1);
    else openLevels();
  };
  $('#btnReplay').onclick = () => loadLevel(state.index);
  $('#btnTutNext').onclick = nextTutorial;

  // 缩放时重排
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (!state.busy) renderBoard(); }, 140);
  });

  /* ── 启动 ── */
  load();
  // 调试用：?skipTut=1 直接进入关卡
  if (/[?&]skipTut=1/.test(location.search)) state.tutDone = true;
  // 调试用：?level=50 直接跳到指定关
  const lvStart = parseInt((location.search.match(/[?&]level=(\d+)/) || [])[1], 10);
  loadLevel(Number.isFinite(lvStart) && lvStart >= 1 && lvStart <= LEVELS.length ? lvStart - 1 : 0);
  if (!state.tutDone) {
    el.tutorial.classList.add('on');
    tutStep = 0;
    renderTutorial();
  }

  // 调试用：?auto=1 自动演示一关（贪心：总选最长链）
  if (/[?&]auto=1/.test(location.search)) {
    let step = 0;
    const tick = setInterval(() => {
      if (state.busy) return;
      if (step > 60 || E.remaining(state.board) === 0) { clearInterval(tick); return; }
      const mv = E.fireable(state.board, state.w, state.h);
      if (!mv.length) { clearInterval(tick); return; }
      let best = mv[0], bl = 0;
      mv.forEach(m => {
        const ch = E.chainOf(state.board, state.w, state.h, m);
        if (ch && ch.length > bl) { bl = ch.length; best = m; }
      });
      onCellClick(best);
      step++;
    }, 460);
  }

  // 调试用：?levels=1 直接打开选关面板
  if (/[?&]levels=1/.test(location.search)) openLevels();

  // 调试用：?stuck=1 直接展示卡死结算
  if (/[?&]stuck=1/.test(location.search)) {
    setTimeout(onStuck, 300);
  }

  // 调试用：?fail=1 直接展示"步数用完"结算
  if (/[?&]fail=1/.test(location.search)) {
    state.moves = state.budget;
    refreshHUD();
    setTimeout(onOutOfMoves, 300);
  }

  if (/[?&]debug=1/.test(location.search)) {
    setTimeout(() => {
      const rows = ['innerWidth=' + innerWidth + ' innerHeight=' + innerHeight];
      ['#app', '#hud', '#stage', '#board', '#bar'].forEach(s => {
        const e = document.querySelector(s);
        if (!e) { rows.push(s + ' MISSING'); return; }
        const r = e.getBoundingClientRect();
        rows.push(`${s} left=${r.left.toFixed(1)} w=${r.width.toFixed(1)} right=${r.right.toFixed(1)}`);
      });
      const c = document.querySelector('.cell');
      if (c) rows.push('.cell=' + c.getBoundingClientRect().width.toFixed(1));
      const pre = document.createElement('pre');
      pre.style.cssText = 'position:absolute;top:0;left:0;z-index:999;background:#fff;font:11px monospace;padding:4px;margin:0';
      pre.textContent = rows.join('\n');
      document.body.appendChild(pre);
    }, 300);
  }
})();
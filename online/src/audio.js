/* One Line — 音效（Web Audio 合成，零外部资源）
 * 核心思路：链上第 k 个箭头对应五声音阶第 k 级音高，
 * 长链会自然形成上行音阶，形成听觉上的"多米诺"。
 */
(function (root) {
  'use strict';

  // C 大调五声音阶（跨两个八度），长链也不会走调
  const SCALE = [
    261.63, 293.66, 329.63, 392.00, 440.00,   // C4 D4 E4 G4 A4
    523.25, 587.33, 659.25, 783.99, 880.00,   // C5 D5 E5 G5 A5
    1046.50, 1174.66, 1318.51                    // C6 D6 E6
  ];

  let ctx = null;
  let muted = false;
  let master = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.22;         // 整体音量克制，休闲游戏不该吵
    master.connect(ctx.destination);
    return ctx;
  }

  // 浏览器策略：首次用户交互后才能出声
  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }

  /* 单个音：freq 频率，dur 时长，type 波形，vol 音量，delay 延迟触发 */
  function blip(freq, dur, type, vol, delay) {
    if (muted) return;
    const c = ensure();
    if (!c || c.state === 'suspended') return;
    const t0 = c.currentTime + (delay || 0);
    const osc = c.createOscillator();
    const g = c.createGain();

    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);

    // 快起慢落，模拟"啵"的打击感
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol === undefined ? 0.6 : vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /* 飞出一个箭头：k 为在链中的序号（从 0 开始）
   * 音高随序号上升，形成接力感 */
  function fire(k) {
    const note = SCALE[Math.min(k, SCALE.length - 1)];
    blip(note, 0.16, 'triangle', 0.5, 0);
    // 加一层低八度的木质底噪，让声音更"实"
    if (k === 0) blip(note / 2, 0.1, 'sine', 0.28, 0);
  }

  /* 连锁达成奖励音：链长 3 起，加一个亮的和弦点缀 */
  function combo(n) {
    if (n < 3) return;
    const base = SCALE[Math.min(n, 8)] * 2;
    blip(base, 0.22, 'sine', 0.34, 0.04);
    blip(base * 1.5, 0.26, 'sine', 0.22, 0.09);
  }

  /* 通关：上行琶音 */
  function win() {
    const arp = [SCALE[5], SCALE[7], SCALE[9], SCALE[11]];
    arp.forEach((f, i) => {
      blip(f, 0.34, 'triangle', 0.5, i * 0.085);
    });
    blip(SCALE[11] * 2, 0.5, 'sine', 0.24, 0.36);
  }

  /* 不可点击时的轻提示（很轻，不能像惩罚） */
  function block() {
    blip(150, 0.07, 'sine', 0.2, 0);
  }

  /* 界面按钮 */
  function tap() {
    blip(660, 0.05, 'sine', 0.24, 0);
  }

  /* 撤销 */
  function undo() {
    blip(392, 0.1, 'sine', 0.28, 0);
    blip(311.13, 0.12, 'sine', 0.22, 0.05);
  }

  function setMuted(v) {
    muted = !!v;
    if (master) master.gain.value = muted ? 0 : 0.22;
  }

  function isMuted() { return muted; }

  const api = { unlock, fire, combo, win, block, tap, undo, setMuted, isMuted };
  root.OneLineAudio = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
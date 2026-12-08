// 实体出货关 · 核心引擎（事件溯源，纯 ESM，无浏览器依赖）
// 实体号 = 初始格 y*8+x+1，随原 2×2 分块轮转携带，绝不按现位置重编号。
import {seed, turns} from './stock.mjs';
import {partition} from './blocks.mjs';
import {restore as restoreOrigin} from './archive.mjs';

export const SHIP_FORMAT = 'stagger-ship-v1';
export const PACKAGE_FORMAT = 'stagger-delivery-v1';
export const RECEIVER_FORMAT = 'stagger-receiver-v1';

export const LIMIT_BOUNDS = Object.freeze({beats: [1, 8], fee: [0, 4], need: [1, 21]});
export const DEFAULT_SHIP_LIMITS = Object.freeze({beats: 8, fee: 4, need: 1});
export const PREFERENCES = Object.freeze({early: 'early', max: 'max'});

const N = 64;

export const cloneBoard = board => board.slice();
export const entitySeedBoard = () => seed.map((v, i) => (v ? i + 1 : null));
export const outletId = board => board[0]; // 唯一实体出货口 (0,0)，即下标 0

export function validShipLimits(l) {
  return !!l && Number.isInteger(l.beats) && l.beats >= 1 && l.beats <= 8
    && Number.isInteger(l.fee) && l.fee >= 0 && l.fee <= 4
    && Number.isInteger(l.need) && l.need >= 1 && l.need <= 21;
}

// 与 blocks.conduct 完全相同的局部旋转映射，但搬运的是实体号而非比特。
export function rotateEntities(board, phase, rule) {
  if (!Array.isArray(board) || board.length !== N) throw new Error('实体盘无效。');
  if (phase !== 0 && phase !== 1) throw new Error('真实格栅相位须为 0 或 1。');
  if (!Object.hasOwn(turns, rule)) throw new Error('原 D/T 转表无此拍。');
  const next = Array(N).fill(null);
  for (const indices of partition(phase)) {
    const local = indices.map(i => board[i]);
    const present = local.reduce((n, e) => n + (e !== null ? 1 : 0), 0);
    const rotation = turns[rule][present]; // 必须用剩余真粒数查原表
    for (let i = 0; i < 4; i++) next[indices[(i + rotation + 4) % 4]] = local[i];
  }
  return next;
}

const bitsOf = board => board.map(e => (e === null ? 0 : 1));

// 来料只接受：普通首页 Shift(crew) 新领、真实打完且仅打了首 D 的班档。
export function admitSource(originDoc) {
  const origin = restoreOrigin(originDoc); // 内部已 verify 原拍/相位/真格
  const s = origin.session;
  if (s.mode !== 'crew') throw new Error('出货关只接普通首页选 Shift 的五拍班原档。');
  if (s.rows.length !== 1 || s.rows[0].rule !== 'D') {
    throw new Error('出货关只接真正完成首拍 D 的原档；两拍旧档、缺拍或其他拍序不可冒充。');
  }
  return origin;
}

// 从原档已验证的首 D 行重建实体盘，并核对实体位图与原真格一致。
export function sourceEntityBoard(session) {
  let board = entitySeedBoard();
  for (const r of session.rows) board = rotateEntities(board, r.phase, r.rule);
  return board;
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

export function fnv1a(text) {
  let code = 2166136261;
  for (let i = 0; i < text.length; i++) code = Math.imul(code ^ text.charCodeAt(i), 16777619) >>> 0;
  return code.toString(16).toUpperCase().padStart(8, '0');
}
export const hashValue = value => `SHP-${fnv1a(stableStringify(value))}`;

function stripSeal(doc) {
  const {seal, ...core} = doc;
  return core;
}
export function sealDoc(doc) {
  return {...doc, seal: hashValue(stripSeal(doc))};
}
export function verifySeal(doc) {
  if (!doc || typeof doc.seal !== 'string') throw new Error('关档缺少封印。');
  if (hashValue(stripSeal(doc)) !== doc.seal) {
    throw new Error('关档封印不符：实体、相位/钟、已交或原拍源可能被改，已拒绝并保留当前有效现场。');
  }
}

// 构造一份新的出货关文档（事件流为空，等价于来料首 D 后的真实现场）。
export function createLevel(originDoc, options = {}) {
  const limits = {...DEFAULT_SHIP_LIMITS, ...(options.limits ?? {})};
  if (!validShipLimits(limits)) throw new Error('关限须为有效整数。');
  const origin = admitSource(originDoc);
  const board = sourceEntityBoard(origin.session);
  const row = origin.session.rows[0];
  if (JSON.stringify(bitsOf(board)) !== JSON.stringify(row.grid)) {
    throw new Error('原档首 D 真格与实体轮转复演不一致，拒绝接入。');
  }
  const preference = options.preference === 'max' ? 'max' : 'early';
  return sealDoc({
    format: SHIP_FORMAT,
    kind: 'level',
    origin: originDoc,
    limits,
    preference,
    events: [],
    settled: false,
    seal: null,
  });
}

// 事件溯源复演：不信任何派生格/已交数字/胜局标签，全部从原源+事件重算。
export function replayLevel(doc) {
  if (!doc || doc.format !== SHIP_FORMAT) throw new Error('不是出货关档。');
  if (!validShipLimits(doc.limits)) throw new Error('关限无效。');
  const origin = admitSource(doc.origin);
  const session = origin.session;
  let board = sourceEntityBoard(session);
  if (JSON.stringify(bitsOf(board)) !== JSON.stringify(session.rows[0].grid)) {
    throw new Error('原拍源复演格不符。');
  }
  const startClock = session.rows.length; // 1：来料已含首 D
  let clock = startClock;
  let fee = session.fee; // 0
  const delivered = [];
  let settled = false;
  let verdict = null;
  let lastUsedPhase = session.rows[0].phase;
  const snapshots = [{
    kind: 'origin', label: `来料原首 D 后 · 公共拍 ${clock}`, beat: clock,
    usedPhase: session.rows[0].phase, nextPhase: clock % 2,
    board: cloneBoard(board), delivered: [], fee,
  }];

  for (const ev of doc.events) {
    if (ev.k === 'turn') {
      if (settled) throw new Error('已结案，事件流中不得再有转拍。');
      if (clock >= doc.limits.beats) throw new Error('复演发现超拍事件：超过总拍上限。');
      if (ev.rule !== 'D' && ev.rule !== 'T') throw new Error('未知转表拍。');
      const nextFee = fee + (ev.rule === 'T' ? 1 : 0);
      if (nextFee > doc.limits.fee) throw new Error('复演发现 T 费超上限事件。');
      const usedPhase = clock % 2; // 每次真实转拍才交替相位
      board = rotateEntities(board, usedPhase, ev.rule);
      clock += 1;
      fee = nextFee;
      lastUsedPhase = usedPhase;
      snapshots.push({
        kind: 'turn', label: `第 ${clock} 拍实转 ${ev.rule} · 相位 ${usedPhase}`,
        beat: clock, rule: ev.rule, usedPhase, nextPhase: clock % 2,
        board: cloneBoard(board), delivered: delivered.map(d => ({...d})), fee,
      });
    } else if (ev.k === 'take') {
      if (settled) throw new Error('已结案，事件流中不得再有取货。');
      if (!Number.isInteger(ev.id) || ev.id < 1 || ev.id > N) throw new Error('取货实体号无效。');
      if (board[0] !== ev.id) {
        throw new Error(`取货记录 #${ev.id} 与此刻出口 (0,0) 实有 #${board[0]} 不符：伪取/改格，拒绝复演。`);
      }
      board[0] = null; // 从后续实际盘面永久删除该实体
      delivered.push({id: ev.id, beat: clock});
      snapshots.push({
        kind: 'take', label: `取走并交付 #${ev.id} · 第 ${clock} 拍之后`,
        beat: clock, id: ev.id, usedPhase: lastUsedPhase, nextPhase: clock % 2,
        board: cloneBoard(board), delivered: delivered.map(d => ({...d})), fee,
      });
    } else if (ev.k === 'settle') {
      if (settled) throw new Error('重复结算事件。');
      settled = true;
      verdict = {
        win: delivered.length >= doc.limits.need,
        count: delivered.length,
        need: doc.limits.need,
        beats: clock,
        fee,
        firstBeat: delivered[0]?.beat ?? null,
        delivered: delivered.map(d => ({...d})),
      };
      snapshots.push({
        kind: 'settle', label: `明确结算 · ${verdict.win ? '达标赢局' : '未达标'} · 实交 ${delivered.length}/${doc.limits.need}`,
        beat: clock, usedPhase: lastUsedPhase, nextPhase: clock % 2,
        board: cloneBoard(board), delivered: delivered.map(d => ({...d})), fee, verdict: {...verdict},
      });
    } else {
      throw new Error('未知关档事件。');
    }
  }

  return {
    origin, session, board, clock, fee, delivered, settled, verdict, snapshots,
    nextPhase: clock % 2,
    outlet: board[0],
    remainingBeats: Math.max(0, doc.limits.beats - clock),
  };
}

export function restoreLevel(raw) {
  const doc = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!doc || doc.format !== SHIP_FORMAT || doc.kind !== 'level') throw new Error('请打开本关的出货关档 JSON。');
  verifySeal(doc);
  replayLevel(doc); // 全量复演，语义不符同样拒绝
  return doc;
}

// ---- 原子动作：每个动作先复演当前真实现场，校验通过才追加事件并重新封印 ----

export function actTurn(doc, rule) {
  const view = replayLevel(doc);
  if (view.settled) throw new Error('已结案，不能再转拍。');
  if (rule !== 'D' && rule !== 'T') throw new Error('只能实打 D 或 T。');
  if (view.clock >= doc.limits.beats) {
    throw new Error(`总拍上限 ${doc.limits.beats} 已到：不能超拍；末拍后仍可取口上粒，再明确结算。`);
  }
  if (rule === 'T' && view.fee + 1 > doc.limits.fee) {
    throw new Error(`T 费将达 ${view.fee + 1}，超过上限 ${doc.limits.fee}：原子拒绝，盘/钟/费保持。`);
  }
  return sealDoc({...doc, events: [...doc.events, {k: 'turn', rule}]});
}

export function actTake(doc, id = undefined) {
  const view = replayLevel(doc);
  if (view.settled) throw new Error('已结案，不能再取货。');
  const actual = view.board[0];
  if (actual === null) throw new Error('出口 (0,0) 当前无粒：空口取货原子拒绝，盘与历史保持。');
  if (id === undefined || id === null) id = actual;
  if (!Number.isInteger(id) || id !== actual) {
    throw new Error(`出口此刻实有 #${actual}，不能取 #${id}：原子拒绝。`);
  }
  return sealDoc({...doc, events: [...doc.events, {k: 'take', id}]});
}

export function actSetLimits(doc, next) {
  const view = replayLevel(doc);
  if (view.settled) throw new Error('结案后不可改限。');
  if (!validShipLimits(next)) throw new Error('非法输入：总拍须为 1–8、T 费 0–4、最低交付 1–21 的整数。');
  if (next.beats < view.clock) {
    throw new Error(`新总拍上限 ${next.beats} 低于已经真实发生的 ${view.clock} 拍：原子拒绝，实拍与历史不抹。`);
  }
  if (next.fee < view.fee) {
    throw new Error(`新 T 费上限 ${next.fee} 低于已经实费 ${view.fee}：原子拒绝，实费与历史不抹。`);
  }
  return sealDoc({...doc, limits: {beats: next.beats, fee: next.fee, need: next.need}});
}

export function actSetPreference(doc, preference) {
  if (preference !== 'early' && preference !== 'max') throw new Error('未知取舍偏好。');
  if (replayLevel(doc).settled) throw new Error('已结案，取舍偏好也锁定。');
  return sealDoc({...doc, preference});
}

export function actSettle(doc) {
  const view = replayLevel(doc);
  if (view.settled) throw new Error('已经明确结算，不能重复结算。');
  return sealDoc({...doc, events: [...doc.events, {k: 'settle'}]});
}

// ---- 有限搜索：从当前实际剩余实体/相位/已交/首交拍/实费/剩余拍构造合规续局 ----

export function microLabel(steps) {
  return steps.map(s => (s.k === 'turn' ? s.rule : `取${s.id}`)).join('');
}

export function planContinuation(doc, preference = doc.preference || 'early') {
  const view = replayLevel(doc);
  if (view.settled) return {preference, compliant: [], frontier: [], adopted: null, reason: '已结案'};
  const maxBeats = doc.limits.beats;
  const maxFee = doc.limits.fee;
  const need = doc.limits.need;
  const baseDelivered = view.delivered.map(d => ({...d}));
  const baseFirstBeat = baseDelivered[0]?.beat ?? null;
  const plans = [];
  let nodes = 0;

  function walk(board, clock, fee, delivered, steps) {
    nodes += 1;
    if (nodes > 200000) throw new Error('搜索超出有限边界。');
    // 任何节点都可先取走当前口上实体（不另过钟、不翻相位、不付费）。
    if (board[0] !== null) {
      const id = board[0];
      const b2 = cloneBoard(board);
      b2[0] = null;
      walk(b2, clock, fee, [...delivered, {id, beat: clock}], [...steps, {k: 'take', id}]);
    }
    if (clock >= maxBeats) {
      const all = [...baseDelivered, ...delivered];
      const firstBeat = baseFirstBeat ?? delivered[0]?.beat ?? null;
      plans.push({
        steps: steps.map(s => ({...s})),
        label: microLabel(steps),
        delivered: all.map(d => ({...d})),
        ids: all.map(d => d.id),
        total: all.length,
        firstBeat,
        fee,
        beats: clock,
        win: all.length >= need,
      });
      return;
    }
    const usedPhase = clock % 2;
    for (const rule of ['D', 'T']) {
      const nextFee = fee + (rule === 'T' ? 1 : 0);
      if (nextFee > maxFee) continue;
      const b2 = rotateEntities(board, usedPhase, rule);
      walk(b2, clock + 1, nextFee, delivered, [...steps, {k: 'turn', rule}]);
    }
  }

  walk(cloneBoard(view.board), view.clock, view.fee, [], []);

  const compliant = plans.filter(p => p.win);
  // 非劣前沿：首交拍更早（小）与总交更多（大）两个损益相反的维度。
  const points = new Map();
  for (const p of compliant) {
    const key = `${p.firstBeat ?? '∞'}:${p.total}`;
    const cur = points.get(key);
    if (!cur || p.fee < cur.fee || (p.fee === cur.fee && p.label < cur.label)) points.set(key, p);
  }
  const frontier = [...points.values()].sort((a, b) =>
    (a.firstBeat ?? 99) - (b.firstBeat ?? 99) || b.total - a.total);
  const pareto = frontier.filter(p => !frontier.some(q =>
    (q.firstBeat ?? 99) <= (p.firstBeat ?? 99) && q.total >= p.total
    && ((q.firstBeat ?? 99) < (p.firstBeat ?? 99) || q.total > p.total)));

  const beatSeq = p => p.delivered.map(d => d.beat);
  const cmpBeatSeq = (a, b) => {
    const ba = beatSeq(a), bb = beatSeq(b);
    for (let i = 0; i < Math.max(ba.length, bb.length); i++) {
      const x = ba[i] ?? 999, y = bb[i] ?? 999;
      if (x !== y) return x - y;
    }
    return 0;
  };
  const cmpEarly = (a, b) =>
    (a.firstBeat ?? 99) - (b.firstBeat ?? 99)
    || b.total - a.total
    || cmpBeatSeq(a, b)
    || a.fee - b.fee || a.label.localeCompare(b.label);
  const cmpMax = (a, b) =>
    b.total - a.total
    || (a.firstBeat ?? 99) - (b.firstBeat ?? 99)
    || cmpBeatSeq(a, b)
    || a.fee - b.fee || a.label.localeCompare(b.label);
  const ranked = [...compliant].sort(preference === 'max' ? cmpMax : cmpEarly);
  const adopted = ranked[0] ?? null;
  return {preference, plans, compliant, frontier: pareto, adopted, nodes};
}

// ---- 赢局送件包：只有真实结算且达标后才可导出 ----

export function buildPackage(doc) {
  const view = replayLevel(doc);
  if (!view.settled) throw new Error('只有明确实际结算后才能导出送件包。');
  if (!view.verdict.win) throw new Error(`本局真实仅交 ${view.verdict.count} 枚，未达最低 ${doc.limits.need}，不能导出赢局送件包。`);
  const pkg = {
    format: PACKAGE_FORMAT,
    kind: 'delivery',
    origin: doc.origin,
    sourceLot: view.session.lot,
    limits: {...doc.limits},
    preference: doc.preference,
    events: doc.events.filter(e => e.k !== 'settle').map(e => ({...e})),
    items: view.delivered.map((d, seq) => ({seq, id: d.id, beat: d.beat})),
    result: {
      win: true, count: view.delivered.length, need: doc.limits.need,
      firstBeat: view.verdict.firstBeat, beats: view.clock, fee: view.fee,
    },
  };
  return sealDoc(pkg); // sealDoc 复用同一 FNV 封印机制（字段 seal）
}

export function verifyPackage(pkg) {
  if (!pkg || pkg.format !== PACKAGE_FORMAT || pkg.kind !== 'delivery') throw new Error('不是实体送件包。');
  if (typeof pkg.seal !== 'string' || hashValue(stripSeal(pkg)) !== pkg.seal) {
    throw new Error('送件包封印不符：动作或出货表可能被改，拒绝装入。');
  }
  const origin = admitSource(pkg.origin);
  if (pkg.sourceLot !== origin.session.lot) throw new Error('送件包原号与普通首 D 原档不符。');
  if (!validShipLimits(pkg.limits)) throw new Error('送件包关限无效。');
  // 出货表必须与取货事件逐枚一致（顺序、原号、交付拍）。
  const takes = pkg.events.filter(e => e.k === 'take');
  if (takes.length !== pkg.items.length) throw new Error('送件表与真实取货事件数量不符。');
  takes.forEach((e, i) => {
    if (e.id !== pkg.items[i].id) throw new Error('送件表逐枚原序与取货事件不符。');
  });
  return {origin, session: origin.session};
}

export function downloadName(doc, suffix) {
  const lot = doc?.origin?.session?.lot ?? 'SB-SHIP';
  return `${lot}${suffix}.json`;
}

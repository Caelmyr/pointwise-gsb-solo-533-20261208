import {defaults, legalLimits, modes, seed} from './stock.mjs';
import {conduct, count, neighbors} from './blocks.mjs';

export function fresh(mode, lot) {
  if (!Object.hasOwn(modes,mode) || typeof lot !== 'string' || !/^SB-[A-Z0-9]{6,18}$/.test(lot)) throw new Error('原班模式或原号无效。');
  return {mode, lot, fee:0, rows:[]};
}

export const present = session => session.rows.at(-1)?.grid ?? seed;
export const phaseFor = (session, i = session.rows.length) => (modes[session.mode][0] + i) % 2;
export const finished = session => session.rows.length === modes[session.mode][1];

export function pulse(session, rule, limits = defaults) {
  if (finished(session)) throw new Error('本班已实走末拍。');
  if (!legalLimits(limits)) throw new Error('费用或邻接边界无效。');
  if (session.rows.length === 0 && rule !== 'D') throw new Error('原班首拍固定为 D。');
  const fee = session.fee + Number(rule === 'T');
  if (fee > limits.fee) throw new Error('这一步实际费用超过班限。');
  const phase = phaseFor(session);
  const grid = conduct(present(session),phase,rule);
  const row = {tick:session.rows.length+1, rule, phase, fee, grid, particles:count(grid), adjacent:neighbors(grid)};
  return {...session, fee, rows:[...session.rows,row]};
}

export function verify(session) {
  const check = session.rows.reduce((s,r)=>pulse(s,r.rule),fresh(session.mode,session.lot));
  if (JSON.stringify(check) !== JSON.stringify(session)) throw new Error('原拍、相位或实际格无法复演。');
  return check;
}

export function seal(session) {
  if (!finished(session)) throw new Error('真实末拍齐全后才可生成原封。');
  let code = 2166136261;
  for (const ch of JSON.stringify(session)) code = Math.imul(code ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `SB-${code.toString(16).toUpperCase().padStart(8,'0')}`;
}

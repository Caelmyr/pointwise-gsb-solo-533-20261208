import {docks,seed} from './stock.mjs';
import {conduct,count,difference,neighbors} from './blocks.mjs';
import {finished,present,seal} from './journal.mjs';

export function start(session, dock) {
  if (session.mode!=='crew' || !finished(session) || !Object.hasOwn(docks,dock)) throw new Error('请用实际完成的五拍原封和本地读台。');
  return {source:seal(session),dock,serial:docks[dock].serial,rows:[]};
}

export function undo(session, run) {
  if (run.source!==seal(session) || !Object.hasOwn(docks,run.dock) || run.serial!==docks[run.dock].serial) throw new Error('逆放台与原封不符。');
  const i=run.rows.length;
  const tick=session.rows.length-i;
  if (tick<1) throw new Error('此台已读完。');
  const phase=docks[run.dock].phases[i];
  const rule=session.rows[tick-1].rule;
  const before=i ? run.rows[i-1].grid : present(session);
  const grid=before===null || phase===null ? null : conduct(before,phase,rule,true);
  const row={tick,phase,rule,grid,particles:grid===null ? null : count(grid),adjacent:grid===null ? null : neighbors(grid),
             difference:grid===null ? null : difference(grid,seed)};
  return {...run, rows:[...run.rows,row]};
}

export function judge(run) {
  if (run.rows.length<5 || run.rows.at(-1).grid===null) return 'pending';
  return run.rows.at(-1).difference.length ? 'reject' : 'accept';
}

export function verifyRun(session, run) {
  const check=run.rows.reduce(r=>undo(session,r),start(session,run.dock));
  if (JSON.stringify(check)!==JSON.stringify(run)) throw new Error('当地真实相位、逆放格或原封无法复验。');
  return check;
}

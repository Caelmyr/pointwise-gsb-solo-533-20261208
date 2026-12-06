import {legalLimits,seed,size} from './stock.mjs';
import {count,partition} from './blocks.mjs';
import {finished,present,seal,verify} from './journal.mjs';
import {judge,verifyRun} from './receiver.mjs';

export function save(data) { return JSON.stringify({format:'stagger-board-v1',...data},null,2)+'\n'; }

export function restore(raw) {
  const a=typeof raw==='string' ? JSON.parse(raw) : raw;
  if (a?.format!=='stagger-board-v1' || !legalLimits(a.limits) || !Array.isArray(a.runs) || !Array.isArray(a.examples)) throw new Error('请打开本台的原班 JSON。');
  const session=verify(a.session);
  const examples=a.examples.map(s=>{s=verify(s);if (s.mode==='crew' || !finished(s)) throw new Error('旧图对照片须是真完成单拍。');return s;});
  if (new Set(examples.map(e=>e.mode)).size!==examples.length) throw new Error('两张教学牌来源重复。');
  const runs=a.runs.map(r=>verifyRun(session,r));
  if (new Set(runs.map(r=>r.dock)).size!==runs.length || (a.selected!==null && !runs.some(r=>r.dock===a.selected))) throw new Error('本站读不能串台。');
  if (a.adopted!==null && (session.mode!=='crew' || !/^[DT]{5}$/.test(a.adopted) || !a.adopted.startsWith(session.rows.map(r=>r.rule).join('')))) throw new Error('采用班单与实际前缀不同。');
  return {session,examples,runs,selected:a.selected,adopted:a.adopted,limits:a.limits};
}

export function oldImage(canvas, grid) {
  const c=canvas.getContext('2d');const w=canvas.width,h=canvas.height;
  c.fillStyle='#ece5d5'; c.fillRect(0,0,w,h);
  c.font='bold 17px system-ui'; c.fillStyle='#192a37'; c.fillText('粒子数量票',30,42);
  c.fillStyle='#c8c0ae'; c.fillRect(30,70,w-60,35);
  c.fillStyle='#1c5d57'; c.fillRect(30,70,(w-60)*count(grid)/grid.length,35);
  c.fillStyle='#192a37'; c.font='bold 22px monospace'; c.fillText(`${count(grid)} / ${grid.length}`,30,142);
}

export function gridImage(canvas, grid, phase=null) {
  const c=canvas.getContext('2d');const w=canvas.width,h=canvas.height;
  c.fillStyle='#121c24'; c.fillRect(0,0,w,h);
  if (grid===null) {c.fillStyle='#e7bd78';c.font='bold 18px system-ui';c.fillText('实格待读',26,42);return;}
  const step=Math.floor(Math.min(w,h)/size);const left=(w-size*step)/2,top=(h-size*step)/2;
  const anchors=phase===null ? [] : partition(phase);
  for(let i=0;i<grid.length;i++) {
    const block=anchors.findIndex(ids=>ids.includes(i));
    const x=left+(i%size)*step, y=top+Math.floor(i/size)*step;
    c.fillStyle=block<0 || (Math.floor(block/4)+block%4)%2===0 ? '#243b44' : '#2e4751';
    c.fillRect(x+1,y+1,step-2,step-2);
    if(grid[i]) {c.fillStyle='#f1c576';c.beginPath();c.arc(x+step/2,y+step/2,step*.33,0,2*Math.PI);c.fill();}
  }
}

export function strokes(session) {
  const tag=finished(session) ? seal(session) : '';
  return 'lot,seal,tick,phase,rule,fee,x,y,before,after,particles,adjacent\n'+session.rows.flatMap((r,j)=>r.grid.map((v,i)=>
    [session.lot,tag,r.tick,r.phase,r.rule,r.fee,i%size,Math.floor(i/size),(j ? session.rows[j-1].grid : seed)[i],v,r.particles,r.adjacent].join(','))).join('\n')+'\n';
}

export function receipt(session, run) {
  return 'seal,serial,tick,phase,rule,x,y,before,after,particles,different,result\n'+run.rows.flatMap((r,j)=>{
    const old=j ? run.rows[j-1].grid : present(session);
    return Array.from({length:size*size},(_,i)=>[run.source,run.serial,r.tick,r.phase,r.rule,i%size,Math.floor(i/size),old?.[i],r.grid?.[i],r.particles,r.difference?.length,judge(run)].join(','));
  }).join('\n')+'\n';
}

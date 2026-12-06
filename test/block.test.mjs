import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,docks,legalLimits,modes,seed,turns} from '../src/stock.mjs';
import {conduct,count,difference,neighbors,partition,valid} from '../src/blocks.mjs';
import {finished,fresh,phaseFor,present,pulse,seal,verify} from '../src/journal.mjs';
import {orders} from '../src/orders.mjs';
import {judge,start,undo,verifyRun} from '../src/receiver.mjs';
import {gridImage,oldImage,receipt,restore,save,strokes} from '../src/archive.mjs';

const create=(route,mode='crew',lot='SB-FIXTURE1')=>[...route].reduce((s,r)=>pulse(s,r),fresh(mode,lot));
const fixed=()=>create('DTTDT');
const prefix=()=>create('D');
const dock=(session,key,n=5)=>Array.from({length:n}).reduce(r=>undo(session,r),start(session,key));
const parts=(coords)=>{const grid=Array(64).fill(0);for(const i of coords)grid[i]=1;return grid;};
function canvas(){const calls=[];const ctx=new Proxy({},{get:(_,p)=>(...a)=>calls.push([p,...a]),set:(_,p,v)=>(calls.push([p,v]),true)});return {width:300,height:180,getContext:()=>ctx,calls};}
const state=(session,params={})=>({session,examples:[],runs:[],selected:null,adopted:null,limits:defaults,...params});

test('stock: TRAP-01 two true phase fixtures share count but differ on the grid',()=>{const a=present(create('D','even')),b=present(create('D','odd'));assert.equal(count(a),21);assert.equal(count(b),21);assert.equal(difference(a,b).length,26);});
test('stock: fixed board is binary with a conserved educational particle count',()=>{assert.ok(valid(seed));assert.equal(count(seed),21);assert.equal(seed.length,64);});
test('stock: initial phases and true pulse budgets are independent',()=>assert.deepEqual(modes,{even:[0,1],odd:[1,1],crew:[0,5]}));
test('stock: D and T preserve population with distinct local turn tables',()=>assert.deepEqual(turns,{D:[0,1,2,-1,0],T:[0,-1,0,1,0]}));
test('stock: site phases and job limits keep true missing phase distinct from zero',()=>{assert.equal(docks.Covered.phases.at(-1),null);assert.equal(docks.Aligned.phases.at(-1),0);assert.ok(legalLimits(defaults));assert.equal(legalLimits({fee:5,neighbors:12}),false);});

test('blocks: TRAP-02 odd wrapped partition covers each cell exactly once',()=>{const blocks=partition(1);assert.deepEqual(blocks.at(-1),[63,56,0,7]);assert.deepEqual([...new Set(blocks.flat())].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i));});
test('blocks: TRAP-03 real inverse uses opposite turns on all local pattern classes',()=>{const base=partition(0)[0];for(const rule of ['D','T'])for(let bits=0;bits<16;bits++){const grid=parts(base.filter((_,i)=>bits>>i&1));assert.deepEqual(conduct(conduct(grid,0,rule),0,rule,true),grid);}});
test('blocks: declared signed rotation acts through the last wrapped corner',()=>assert.deepEqual(conduct(parts([63]),1,'D'),parts([56])));
test('blocks: east and south wrap neighbors are each counted once',()=>{assert.equal(neighbors(parts([7,0,56])),2);assert.equal(neighbors(Array(64).fill(1)),128);});
test('blocks: reject malformed phase and readings before advancing',()=>{assert.throws(()=>conduct(seed,2,'D'),/相位/);assert.throws(()=>conduct([0,1],0,'T'),/无效/);assert.throws(()=>conduct(seed,0,'Z'),/无效/);});

test('orders: TRAP-04 tightening cost and neighbor caps leaves real first pulse untouched',()=>{const work=prefix();assert.deepEqual(orders(work,{fee:2,neighbors:8}),{eligible:[],front:[]});assert.equal(work.rows.length,1);assert.equal(work.rows[0].rule,'D');});
test('orders: TRAP-05 same-value routes stay distinct in the true five-route frontier',()=>{const x=orders(prefix(),defaults);assert.equal(x.eligible.length,16);assert.deepEqual(x.front.map(({route,fee,adjacent})=>[route,fee,adjacent]),[['DDDDD',0,14],['DDDTD',1,12],['DTDDD',1,12],['DTTDD',2,10],['DTTDT',3,8]]);});
test('orders: exact hard limits isolate the genuinely feasible completion',()=>{assert.deepEqual(orders(prefix(),{fee:3,neighbors:8}).eligible.map(x=>x.route),['DTTDT']);assert.deepEqual(orders(prefix(),{fee:2,neighbors:10}).eligible.map(x=>x.route),['DTTDD']);});
test('orders: fee already incurred rules out smaller caps',()=>assert.equal(orders(create('DT'),{fee:0,neighbors:42}).eligible.length,0));
test('orders: before real first action or after completion no preview becomes actual',()=>{assert.equal(orders(fresh('crew','SB-EMPTY1'),defaults).eligible.length,0);assert.equal(orders(fixed(),defaults).eligible.length,0);});

test('journal: first physical pulse applies the mode phase with no fees',()=>{assert.deepEqual([phaseFor(fresh('odd','SB-ORIGIN1')),phaseFor(prefix()),prefix().fee],[1,1,0]);assert.equal(prefix().rows[0].phase,0);});
test('journal: high final grid records five completed and charged moves',()=>{const w=fixed();assert.equal(w.fee,3);assert.ok(finished(w));assert.equal(w.rows.at(-1).adjacent,8);assert.deepEqual(w.rows.map(r=>r.phase),[0,1,0,1,0]);});
test('journal: no sealing an unfinished true board',()=>{assert.throws(()=>seal(prefix()),/末拍/);assert.throws(()=>pulse(fixed(),'T'),/末拍/);});
test('journal: truth replay refuses a forged recorded bit',()=>{const x=fixed();const bad=structuredClone(x);bad.rows[1].grid[0]^=1;assert.throws(()=>verify(bad),/无法复演/);assert.deepEqual(verify(x),x);});
test('journal: actual pulse fees stay at their declared cap',()=>{assert.throws(()=>pulse(prefix(),'T',{fee:0,neighbors:42}),/费用/);assert.throws(()=>pulse(fresh('crew','SB-FLOW01'),'T'),/首拍/);});

test('receiver: TRAP-06 actual skew plate fails to return the unchanged fixed source',()=>{const w=fixed();const a=dock(w,'Aligned'),b=dock(w,'Skew');assert.equal(a.source,b.source);assert.equal(a.rows.at(-1).difference.length,0);assert.equal(b.rows.at(-1).difference.length,34);assert.deepEqual([judge(a),judge(b)],['accept','reject']);});
test('receiver: TRAP-07 last covered phase leaves that grid missing with four prior grids',()=>{const r=dock(fixed(),'Covered');assert.ok(r.rows.slice(0,4).every(x=>count(x.grid)===21));assert.equal(r.rows[4].phase,null);assert.equal(r.rows[4].grid,null);assert.equal(judge(r),'pending');});
test('receiver: inverse reads real rule in reverse and retains original board state',()=>{const s=fixed(),r=dock(s,'Aligned');assert.deepEqual(r.rows.map(x=>[x.tick,x.rule]),[[5,'T'],[4,'D'],[3,'T'],[2,'T'],[1,'D']]);assert.deepEqual(r.rows.at(-1).grid,seed);assert.equal(s.rows.at(-1).adjacent,8);});
test('receiver: partial remains pending and resumes the identical read',()=>{const w=fixed(),h=dock(w,'Aligned',1),full=dock(w,'Aligned');assert.equal(judge(h),'pending');assert.deepEqual(verifyRun(w,h),h);assert.deepEqual(undo(w,h).rows,full.rows.slice(0,2));});
test('receiver: reject other source and extra read after five true steps',()=>{assert.throws(()=>undo(fixed(),start(create('DDDDD'),'Aligned')),/原封/);assert.throws(()=>undo(fixed(),dock(fixed(),'Aligned')),/读完/);});

test('archive: TRAP-08 true local phase cannot be swapped in a saved receiver log',()=>{const s=fixed(),r=dock(s,'Skew',1);const data=state(s,{runs:[r],selected:'Skew'});assert.deepEqual(restore(save(data)),data);r.rows[0].phase=1;assert.throws(()=>restore(save(data)),/实际|真实/);});
test('archive: old raster is identical regardless of how the true board moved',()=>{const a=canvas(),b=canvas(),c=canvas(),d=canvas();const ea=present(create('D','even')),od=present(create('D','odd'));oldImage(a,ea);oldImage(b,od);assert.deepEqual(a.calls,b.calls);gridImage(c,ea);gridImage(d,od);assert.notDeepEqual(c.calls,d.calls);});
test('archive: actual logs give 64 cells per physical pulse and a raw zero',()=>{const log=strokes(fixed()).trim().split('\n');assert.equal(log.length,321);assert.match(log[1],/,0,0,0,[01],21,/);});
test('archive: preserve true applied prefix and an adopted mobile route',()=>{const s=create('DT');const a=state(s,{adopted:'DTTDT'});assert.deepEqual(restore(save(a)),a);assert.throws(()=>restore(save({...a,adopted:'DDDDD'})),/前缀/);});
test('archive: actual missing final grid retains before bits and blank final bits',()=>{const s=fixed(),r=dock(s,'Covered');const csv=receipt(s,r).trim().split('\n');assert.equal(csv.length,321);assert.match(csv.at(-1),/,1,,D,7,7,[01],,,,pending$/);});

import {defaults,legalLimits,modes} from './stock.mjs';
import {count,difference,neighbors} from './blocks.mjs';
import {finished,fresh,phaseFor,present,pulse,seal} from './journal.mjs';
import {orders} from './orders.mjs';
import {judge,start,undo} from './receiver.mjs';
import {gridImage,oldImage,receipt,restore,save,strokes} from './archive.mjs';

const $=id=>document.getElementById(id);
const lot=()=>`SB-${crypto.randomUUID().replaceAll('-','').slice(0,10).toUpperCase()}`;
const route=session=>session.rows.map(r=>r.rule).join('');
const labels={even:'Even',odd:'Odd',crew:'Shift'};
const decisions={accept:'实收 · 原格全部相同',reject:'实退 · 原格存在差异',pending:'实待补'};
let state={session:fresh('even',lot()), limits:{...defaults}, runs:[], selected:null, adopted:null, examples:[]};
const message=value=>{$('message').textContent=value;};
const el=(tag,value)=>{const node=document.createElement(tag);if(value!==undefined)node.textContent=value;return node;};
const fileName=(extra='')=>`${state.session.lot}${extra}`;

function download(payload,type,name){
  const url=URL.createObjectURL(payload instanceof Blob ? payload : new Blob([payload],{type}));
  const anchor=el('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
const image=(id,name)=>$(id).toBlob(b=>download(b,'image/png',name));
function table(target,rows){ $(target).replaceChildren(...rows.map(cells=>{const tr=el('tr');tr.append(...cells.map(cell=>el('td',cell??'未读')));return tr;})); }
const selectedRun=()=>state.runs.find(r=>r.dock===state.selected);
function activePlan(){
  if (!state.adopted) return null;
  const {session,limits}=state;
  return orders(session,limits).eligible.find(q=>q.route===state.adopted);
}

function apply(rule,following=false){
  state.session=pulse(state.session,rule,state.limits);
  if (state.adopted&&!state.adopted.startsWith(route(state.session))) state.adopted=null;
  if(state.session.mode!=='crew' && finished(state.session)){
    state.examples=[...state.examples.filter(x=>x.mode!==state.session.mode),state.session];
  }
  message(`原班实拍 ${state.session.rows.length} 已写入${following?' · 按已领班单':''}。`);
}

function render(){
  const {session,limits,runs,adopted,examples}=state;
  const grid=present(session), done=finished(session), phase=phaseFor(session);
  $('mode').value=session.mode;
  $('cap-fee').value=limits.fee;$('cap-adj').value=limits.neighbors;
  $('do-d').disabled=done;
  $('do-t').disabled=done || session.mode!=='crew' || session.rows.length===0 || session.fee>=limits.fee;
  $('stroke-out').disabled=session.rows.length===0;
  $('stage').textContent=`实拍 ${session.rows.length}/${modes[session.mode][1]} · T 费 ${session.fee}${done?' · 原封 '+seal(session):' · 下一实相 '+phase}`;
  $('at-grid').textContent=`${labels[session.mode]} ${session.lot} · 实粒 ${count(grid)} · 横纵邻偶 ${neighbors(grid)}`;
  oldImage($('old'),grid);gridImage($('current'),grid,session.rows.at(-1)?.phase??phase);
  table('trace',session.rows.map(r=>[r.tick,r.phase,r.rule,r.fee,r.particles,r.adjacent]));
  const sampleNodes=examples.map(s=>{
    const row=el('div');row.className='sample';
    row.append(el('p',`${labels[s.mode]} · ${seal(s)} · 实相 ${s.rows[0].phase} · ${count(present(s))} 粒`));
    const proof=el('button','打开这张原班');proof.onclick=()=>{state={...state, session:s,selected:null,runs:[],adopted:null};message('原班已打开。');render();};
    row.append(proof);return row;
  });
  if (examples.length===2) sampleNodes.push(el('p',`两旧图粒数相同；两个实终格有 ${difference(...examples.map(present)).length} 格不同。`));
  $('samples').replaceChildren(...sampleNodes);
  const {eligible,front}=orders(session,limits), chosen=activePlan();
  $('offer-count').textContent=done&&session.mode==='crew' ? (session.fee<=limits.fee && neighbors(grid)<=limits.neighbors ? '实完 · 当前班限内' : '实完 · 当前班限外') : `${eligible.length} 可行 · ${front.length} 非劣${!eligible.length&&session.mode==='crew'&&session.rows.length?' · 无解，实前缀保留':''}`;
  $('chosen').textContent=adopted ? `已领 ${adopted} · ${chosen?'可以实续':done?'真末拍已录':'当前上限暂停本案'}` : '';
  $('next').disabled=!chosen;
  $('offers').replaceChildren(...front.map(q=>{
    const card=el('article');card.className='offer';card.dataset.route=q.route;
    const button=el('button','采用');button.onclick=()=>{state.adopted=q.route;message('班单已采用。');render();};
    card.append(el('code',q.route),el('div',`T 费 ${q.fee} · 邻偶 ${q.adjacent}`),button);return card;
  }));
  $('r-fit').disabled=!done||session.mode!=='crew';
  const run=selectedRun();
  $('r-save').disabled=!run;$('r-next').disabled=!run||run.rows.length>=5;$('r-csv').disabled=!run||!run.rows.length;
  const last=run?.rows.at(-1), result=run ? judge(run) : 'pending';
  $('r-status').className=`result-${result}`;
  $('r-status').textContent=run ? `${run.source} · ${run.serial} · ${decisions[result]}${last?.phase===null?' · 末相片遮读':''}` : '等待原封';
  gridImage($('r-grid'),last ? last.grid : (run ? grid : null),last?.phase??null);
  table('r-rows',(run?.rows??[]).map(r=>[r.tick,r.phase,r.rule,r.particles,r.difference?.length]));
  $('r-runs').replaceChildren(...runs.map(r=>{
    const button=el('button',`${r.dock} ${decisions[judge(r)].split(' · ')[0]}`);
    button.onclick=()=>{state.selected=r.dock;$('r-mode').value=r.dock;render();};return button;
  }));
}
function handle(id,fn){$(id).onclick=()=>{try{fn();render();}catch(error){message(error.message);}};}
handle('fresh',()=>{state={...state,session:fresh($('mode').value,lot()),runs:[],selected:null,adopted:null};message('新领原班。');});
handle('do-d',()=>apply('D'));
handle('do-t',()=>apply('T'));
handle('next',()=>{const plan=activePlan();if(!plan)throw new Error('当前实前缀没有可用工单。');apply(plan.route[state.session.rows.length],true);});
const updateLimits=()=>{const limits={fee:$('cap-fee').valueAsNumber,neighbors:$('cap-adj').valueAsNumber};if(legalLimits(limits)){state.limits=limits;render();}};
$('cap-fee').oninput=updateLimits;$('cap-adj').oninput=updateLimits;
handle('old-out',()=>image('old',fileName('-old.png')));handle('grid-out',()=>image('current',fileName('-true.png')));
handle('stroke-out',()=>download(strokes(state.session),'text/csv',fileName('-actual.csv')));
handle('file',()=>download(save(state),'application/json',fileName('.json')));
$('open').onchange=async()=>{
  const file=$('open').files[0];$('open').value='';if(!file)return;
  try{state=restore(await file.text());if(state.selected)$('r-mode').value=state.selected;render();message('原班已打开 · 真账已复演。');}catch(error){message(error.message);}
};
handle('r-fit',()=>{
  const dock=$('r-mode').value;
  const current=state.runs.find(r=>r.dock===dock);
  if(!current) state.runs=[...state.runs,start(state.session,dock)];
  state.selected=dock;message('独立台已装原封。');
});
handle('r-next',()=>{const run=selectedRun(),next=undo(state.session,run);state.runs=state.runs.map(r=>r===run ? next : r);message('本站真实读已记。');});
handle('r-save',()=>download(save(state),'application/json',fileName(`-${selectedRun().dock}.json`)));
handle('r-csv',()=>download(receipt(state.session,selectedRun()),'text/csv',fileName(`-${selectedRun().dock}.csv`)));
render();

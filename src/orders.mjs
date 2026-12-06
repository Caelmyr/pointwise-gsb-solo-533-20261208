import {legalLimits, modes} from './stock.mjs';
import {finished, present, pulse} from './journal.mjs';
import {neighbors} from './blocks.mjs';

export function orders(session, limits) {
  if (session.mode !== 'crew' || session.rows.length === 0 || finished(session) || !legalLimits(limits) || session.fee > limits.fee) return {eligible:[],front:[]};
  const eligible=[];
  function visit(s) {
    if (s.rows.length === modes.crew[1]) {
      const adjacent = neighbors(present(s));
      if (adjacent <= limits.neighbors) eligible.push({route:s.rows.map(r=>r.rule).join(''), fee:s.fee, adjacent});
      return;
    }
    visit(pulse(s,'D',limits));
    if (s.fee < limits.fee) visit(pulse(s,'T',limits));
  }
  visit(session);
  eligible.sort((a,b)=>a.fee-b.fee || a.adjacent-b.adjacent || a.route.localeCompare(b.route));
  const front=eligible.filter(q=>!eligible.some(p=>p.fee<=q.fee && p.adjacent<=q.adjacent && (p.fee<q.fee || p.adjacent<q.adjacent)));
  return {eligible,front};
}

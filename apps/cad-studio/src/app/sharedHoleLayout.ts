import type { Command, Ctx, Field, Values } from '@barocss/cad-model/app';
import { holePatternEditProblem } from '@barocss/cad-model/app/holePatternInput';
import { dropStaleMade, type HolePattern, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { refusal } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export const SHARED_HOLE_LAYOUT_EDIT = 'edit-shared-hole-layout';

type Hole = Extract<ModelNode, { kind: 'hole' }>;
export type SharedHoleLayoutPair = { through: number; counterbore: number; first: Hole; second: Hole };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const samePattern = (a?: HolePattern, b?: HolePattern) => !a || !b ? a === b : a.count === b.count
  && ('step' in a && 'step' in b ? a.step.every((v,k) => v === b.step[k]) : 'about' in a && 'about' in b && a.about.every((v,k) => v === b.about[k]));
const validPattern = (p?: HolePattern) => !p || (Number.isInteger(p.count) && p.count >= 1 && p.count <= 64
  && ('step' in p ? p.step : p.about).every(finite));
const plain = (h: Hole) => !h.held && !h.suppressed && !h.made && !h.thread && h.countersink === undefined && h.csk === undefined
  && !('routeBundleMember' in h) && validPattern(h.pattern) && h.center.every(finite) && finite(h.radius) && h.radius > 0;

/** A compatible pair is only an offer for an explicit one-time edit, never evidence of creation provenance. */
export function sharedHoleLayoutPair(nodes: readonly ModelNode[], index: number): SharedHoleLayoutPair | null {
  for (const through of [index, index - 1]) {
    const first = nodes[through], second = nodes[through + 1];
    if (first?.kind !== 'hole' || second?.kind !== 'hole' || !plain(first) || !plain(second)
      || first.depth !== undefined || !finite(second.depth) || second.depth <= 0
      || !finite(first.radius) || !finite(second.radius) || second.radius <= first.radius
      || second.parent.node !== through || second.parent.side !== 'solid'
      || (first.axis ?? 'z') !== (second.axis ?? 'z') || (first.side ?? 'max') !== (second.side ?? 'max') || first.face !== second.face
      || !first.center.every((v,k) => v === second.center[k]) || !samePattern(first.pattern, second.pattern)) continue;
    return { through, counterbore: through + 1, first, second };
  }
  return null;
}

const axes = { z: ['X','Y'], x: ['Y','Z'], y: ['X','Z'] } as const;
const round4 = (n: number): number => {
  if (!Number.isFinite(n)) return n;
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
};
export function sharedHoleLayoutCommand(owner: StudioDoc, pair: SharedHoleLayoutPair, isCurrent: () => boolean = () => true): Command {
  const ids = `${pair.first.id ?? pair.through} + ${pair.second.id ?? pair.counterbore}`;
  const plane = axes[pair.first.axis ?? 'z'], pattern = pair.first.pattern;
  const fields: Field[] = [
    { key: 'd', label: 'Through-hole Ø', kind: 'mm', min: 0.1 },
    { key: 'cd', label: 'Counterbore Ø', kind: 'mm', min: 0.2 },
    { key: 'ch', label: 'Counterbore depth', kind: 'mm', min: 0.1 },
    { key: 'c0', label: 'Centre ' + plane[0], kind: 'mm' },
    { key: 'c1', label: 'Centre ' + plane[1], kind: 'mm' },
  ];
  if (pattern) fields.push({key:'count',label:'Copies',kind:'count',min:1,max:64}, ...plane.map((axis,k): Field => ({key:('step' in pattern?'step':'about')+k,label:('step' in pattern?'Step ':'Circle centre ')+axis,kind:'mm'})));
  const current = (ctx: Ctx) => isCurrent() && ctx.doc.nodes.length === owner.nodes.length
    && ctx.doc.nodes.every((n,i) => n === owner.nodes[i]) && ctx.doc.parameters === owner.parameters
    && sharedHoleLayoutPair(owner.nodes, pair.through)?.first === pair.first && owner.nodes[pair.counterbore] === pair.second;
  const origD = round4(Number(pair.first.radius) * 2);
  const origCd = round4(Number(pair.second.radius) * 2);
  const origCh = round4(Number(pair.second.depth));
  const defaults: Values = {
    d: origD,
    cd: origCd,
    ch: origCh,
    c0: round4(pair.first.center[0] as number),
    c1: round4(pair.first.center[1] as number),
    ...(pattern ? { count: pattern.count, ...('step' in pattern ? {step0:round4(pattern.step[0] as number),step1:round4(pattern.step[1] as number)} : {about0:round4(pattern.about[0] as number),about1:round4(pattern.about[1] as number)}) } : {}),
  };
  return { id:SHARED_HOLE_LAYOUT_EDIT,label:`Shared hole layout ${ids}`,icon:'edit',group:'modify',
    hint:'Edit the paired through-hole diameter, counterbore diameter, counterbore depth, and shared centre/pattern together in one atomic step.',
    available: ctx => current(ctx) ? {ok:true} : {ok:false,reason: studioT(loadStudioLocale(), 'solid.sharedHole.changedReason')},
    fields:()=>fields, defaults:()=>({...defaults}),
    steps:()=>[{label:'Counterbore pair',text:'Through-hole diameter, counterbore size, depth, and shared centre update together.',done:true},{label:'Through hole',text:`Ø${origD} · through`,done:true},{label:'Counterbore',text:`Ø${origCd} · depth ${origCh} mm`,done:true}],
    build:(ctx,values)=>{
      if (!current(ctx)) throw refusal('BAD_REFERENCE', studioT(loadStudioLocale(), 'solid.sharedHole.changedReason'));
      const value = (key:string) => { const raw=values[key]; const n=Number(raw); if((typeof raw==='string' && !raw.trim()) || !Number.isFinite(n)) throw refusal('VALUE', studioT(loadStudioLocale(), 'solid.sharedHole.finiteCoords')); return n; };
      const d = values.d !== undefined ? round4(value('d')) : origD;
      const cd = values.cd !== undefined ? round4(value('cd')) : origCd;
      const ch = values.ch !== undefined ? round4(value('ch')) : origCh;
      if (d <= 0) throw refusal('VALUE', 'Through-hole diameter must be greater than zero.');
      if (cd <= d) throw refusal('VALUE', 'Counterbore diameter must be larger than the through-hole diameter.');
      if (ch <= 0) throw refusal('VALUE', 'Counterbore depth must be greater than zero.');
      const nextR1 = Math.abs(d - origD) <= 1e-6 ? pair.first.radius : round4(d / 2);
      const nextR2 = Math.abs(cd - origCd) <= 1e-6 ? pair.second.radius : round4(cd / 2);
      const nextDepth = Math.abs(ch - origCh) <= 1e-6 ? pair.second.depth : ch;
      const rawC0 = round4(value('c0')), rawC1 = round4(value('c1'));
      const c0 = Math.abs(rawC0 - Number(defaults.c0)) <= 1e-6 ? (pair.first.center[0] as number) : rawC0;
      const c1 = Math.abs(rawC1 - Number(defaults.c1)) <= 1e-6 ? (pair.first.center[1] as number) : rawC1;
      const center: [number,number]=[c0,c1];
      let nextPattern: HolePattern | undefined;
      if(pattern){const count=value('count');if(!Number.isInteger(count)||count<1||count>64)throw refusal('HOLE_PATTERN', studioT(loadStudioLocale(), 'solid.sharedHole.copiesWhole'));nextPattern='step'in pattern?{count,step:[value('step0'),value('step1')]}:{count,about:[value('about0'),value('about1')]};}
      const first: Hole = { ...pair.first, radius: nextR1, center: [...center], ...(nextPattern ? { pattern: structuredClone(nextPattern) } : {}) };
      const second: Hole = { ...pair.second, radius: nextR2, depth: nextDepth, center: [...center], ...(nextPattern ? { pattern: structuredClone(nextPattern) } : {}) };
      for(const [before,after] of [[pair.first,first],[pair.second,second]]){const problem=holePatternEditProblem(before,after,owner.parameters);if(problem)throw refusal('HOLE_PATTERN',problem);}
      const same = first.radius === pair.first.radius
        && second.radius === pair.second.radius
        && second.depth === pair.second.depth
        && first.center.every((v,k)=>v===pair.first.center[k])
        && samePattern(first.pattern,pair.first.pattern);
      if(same)return owner;
      return {...owner,nodes:dropStaleMade(owner.nodes,owner.nodes.map((node,i)=>i===pair.through?first:i===pair.counterbore?second:node))};
    },
  };
}

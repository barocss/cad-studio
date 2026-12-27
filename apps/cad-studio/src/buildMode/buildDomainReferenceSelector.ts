import { findBuildSampleById, type BuildSampleId } from './buildSampleCatalog';

export type BarocadDomainId =
  | 'vehicle-rover'
  | 'robot-arm'
  | 'mechanical-gearbox'
  | 'enclosure-electronics'
  | 'sheet-metal'
  | 'organic-architecture';

export interface BarocadDomainReference {
  readonly domain: BarocadDomainId;
  readonly sampleId: BuildSampleId;
  readonly label: string;
  readonly snippet: string;
}

const MAX_REFERENCE_LINES = 45;

interface DomainRule {
  readonly domain: BarocadDomainId;
  readonly label: string;
  readonly match: RegExp;
  readonly pickSample: (prompt: string) => BuildSampleId;
}

const DOMAIN_RULES: readonly DomainRule[] = [
  {
    domain: 'sheet-metal',
    label: 'Sheet Metal / Chassis',
    match:
      /(판금|샤시|섀시|브래킷|브라켓|루버|벤딩|절곡|플랜지|헴|랙마운트|전개도|\b(sheet\s*metal|bracket|louver|flange|hem|rack[\s-]*mount|bent\s*plate)\b)/i,
    pickSample: () => 'louvered-rack-chassis',
  },
  {
    domain: 'robot-arm',
    label: 'Robot / Arm',
    match:
      /(로봇\s*팔|로봇|매니퓰레이터|그리퍼|다관절|서보\s*암|관절|코봇|액추에이터|엑추에이터|\b(robot\s*arm|robotic|manipulator|gripper|cobot|6[\s-]*dof|articulated\s*arm|actuator\s*arm)\b)/i,
    pickSample: () => 'robot-arm-6dof',
  },
  {
    domain: 'vehicle-rover',
    label: 'Vehicle / Rover',
    match:
      /(로버|탐사|자동차|차량|승용차|스포츠카|하이퍼카|쿠페|세단|트럭|버스|탱크|바퀴|4륜|6륜|서스펜션|드론|비행기|항공기|항공모함|잠수함|보트|요트|선박|자전거|오토바이|모터사이클|킥보드|카트|지프|\b(rover|car|vehicle|coupe|hypercar|supercar|sedan|suv|truck|bus|wheel|4wd|6wd|bogie|drone|aircraft|plane|boat|yacht|ship|carrier|bicycle|bike|motorcycle|scooter|kart)\b)/i,
    pickSample: prompt =>
      /(하이퍼카|스포츠카|쿠페|자동차|승용차|세단|\b(hypercar|supercar|coupe|sports?\s*car|sedan|car)\b)/i.test(prompt)
        ? 'hypercar-coupe'
        : 'modular-rover',
  },
  {
    domain: 'mechanical-gearbox',
    label: 'Mechanical / Gearbox',
    match:
      /(기어박스|기어|감속기|감속|캠|웜|베벨|유성기어|플래네터리|리드스크류|베어링|샤프트|스프링|댐퍼|임펠러|터빈|터보|펌프|엔진|밸브|피니언|래크|체인|스프로킷|풀리|클러치|시계|크라운|\b(gearbox|gear|bevel|worm|cam|epicyclic|planetary|leadscrew|bearing|shaft|spring|damper|coilover|impeller|turbine|turbo|pump|engine|valve|rack|pinion|sprocket|pulley|watch|mechanical)\b)/i,
    pickSample: prompt =>
      /(유성|플래네터리|\b(epicyclic|planetary)\b)/i.test(prompt)
        ? 'epicyclic-gearbox'
        : 'right-angle-cam-gearbox',
  },
  {
    domain: 'enclosure-electronics',
    label: 'Enclosure / Electronics',
    match:
      /(인클로저|하우징|케이스|스냅핏|컨트롤러|리모컨|센서|전자|단자함|보스|리브|통풍구|키보드|마우스|스피커|헤드폰|충전기|거치대|폰\s*거치대|노트북\s*스탠드|핸드헬드|디바이스|\b(enclosure|housing|case|snap[\s-]*fit|controller|remote|sensor|electronics|junction\s*box|pcb\s*box|handheld|keyboard|mouse|speaker|headphone|charger|stand|mount|gadget|device)\b)/i,
    pickSample: () => 'snapfit-handheld-enclosure',
  },
  {
    domain: 'organic-architecture',
    label: 'Organic / Architecture',
    match:
      /(화병|도자기|카라페|주전자|머그|컵|병|보틀|텀블러|그릇|조명|램프|가구|의자|테이블|책상|건축|온실|파빌리온|정원|탑|타워|아치|돔|다리|교량|분수|조각|유기|유리집|건물|\b(carafe|vase|ceramic|porcelain|bottle|mug|cup|pitcher|bowl|lamp|lantern|furniture|chair|table|desk|architecture|greenhouse|pavilion|winter\s*garden|conservatory|building|tower|arch|dome|bridge|sculpture|organic|vessel)\b)/i,
    pickSample: prompt =>
      /(온실|정원|파빌리온|건축|유리집|건물|\b(winter\s*garden|greenhouse|pavilion|architecture|building|conservatory)\b)/i.test(prompt)
        ? 'winter-garden'
        : 'ceramic-carafe',
  },
];

function stripStudyBlocks(lines: readonly string[]): string[] {
  const out: string[] = [];
  let skippingStudy = false;
  for (const line of lines) {
    if (/^study\s+\S+:/.test(line)) {
      skippingStudy = true;
      continue;
    }
    if (skippingStudy) {
      if (/^\s+/.test(line)) continue;
      skippingStudy = false;
    }
    out.push(line);
  }
  return out;
}

function compactBarocadSnippet(source: string, maxLines = MAX_REFERENCE_LINES): string {
  const nonEmpty = source
    .split(/\r?\n/)
    .map(line => line.replace(/\s+$/, ''))
    .filter(line => line.trim().length > 0);
  const candidate = nonEmpty.length > maxLines ? stripStudyBlocks(nonEmpty) : nonEmpty;
  const sliced = candidate.slice(0, maxLines);
  while (sliced.length > 0 && /:\s*$/.test(sliced[sliced.length - 1]!)) {
    sliced.pop();
  }
  return sliced.join('\n');
}

/**
 * Classifies a new-build prompt into one of 6 craft domains using bilingual EN/KO keywords
 * and returns a single compact (<= 45 lines) verified `.barocad` reference excerpt.
 */
export function selectBarocadDomainReference(prompt: string): BarocadDomainReference | null {
  const trimmed = prompt.trim();
  if (!trimmed) return null;

  for (const rule of DOMAIN_RULES) {
    if (!rule.match.test(trimmed)) continue;
    const sampleId = rule.pickSample(trimmed);
    const sample = findBuildSampleById(sampleId);
    if (!sample) continue;
    return {
      domain: rule.domain,
      sampleId: sample.id,
      label: rule.label,
      snippet: compactBarocadSnippet(sample.barocadSource, MAX_REFERENCE_LINES),
    };
  }

  return null;
}

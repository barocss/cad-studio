import { t as studioT } from './studioI18n';
import type { StudioLocale } from './studioI18n';

/**
 * Conflict-free i18n module for #719 batch 3:
 * - Boss/Gear/Trim/Sheet/Surface/Mechanical NodeEditor field labels, hints, and choice options
 * - Feature tree step labels (preserving numeric/code suffixes such as `M2 Z20`, `20`, `T1.5`)
 * - Ribbon prerequisite micro-badges (`Face`, `Sk`, `Body`, `Frame`, `Loop`, `Surf`, `Flat`, `Lib`, etc.)
 *
 * Kept separate from `studioI18n.ts`, `en.json`, `ko.json`, and `surfaceMassI18n.ts`
 * so parallel #719 PRs never collide.
 */

export const NODE_FIELD_LABEL_EXTRA_KO: Readonly<Record<string, string>> = Object.freeze({
  // Gear & Transmission
  Module: '모듈',
  Teeth: '잇수',
  'Tooth count': '잇수',
  'Face width': '치폭',
  'Pressure angle': '압력각',
  'Helix angle': '비틀림각',
  'Pitch diameter': '피치원 지름',
  'Pitch Ø': '피치원 지름',
  'Root fillet': '이뿌리 필렛',
  'Backlash': '백래시',
  Bore: '보어',
  'Bore Ø': '보어 지름',
  Hub: '허브',
  'Hub Ø': '허브 지름',
  'Hub length': '허브 길이',
  'Hub width': '허브 폭',
  'Keyway width': '키홈 폭',
  'Keyway depth': '키홈 깊이',
  // Boss & Plastic
  'Mounting boss': '마운팅 보스',
  'Boss height': '보스 높이',
  'Boss Ø': '보스 지름',
  'Base Ø': '바닥 지름',
  'Top Ø': '상단 지름',
  'Outer Ø': '외경',
  'Inner Ø': '내경',
  'Hole Ø': '구멍 지름',
  'Screw Ø': '나사 지름',
  'Counterbore Ø': '카운터보어 지름',
  'Countersink Ø': '카운터싱크 지름',
  'Head height': '머리 높이',
  'Seat depth': '시트 깊이',
  'Rib thickness': '리브 두께',
  'Wall thickness': '벽 두께',
  'Tip radius': '끝 반지름',
  'Draft angle': '구배 각도',
  Draft: '구배',
  Fillet: '필렛',
  Chamfer: '모따기',
  // Trim / Sew / Surface
  Mode: '모드',
  'Trim away': '잘라낼 영역',
  'Trim side': '자르기 방향',
  'Keep side': '유지 방향',
  Keep: '유지',
  Offset: '오프셋',
  Extension: '연장 거리',
  'Cut through': '관통 절단',
  'Through all': '전체 관통',
  'Top face': '윗면',
  'Bottom face': '아랫면',
  Custom: '사용자 지정',
  Flip: '반전',
  'Flip normal': '법선 반전',
  Reverse: '역방향',
  'Both sides': '양방향',
  Symmetric: '대칭',
  Merge: '병합',
  'Cap ends': '양끝 막기',
  Closed: '닫힘',
  // Sheet metal & Patterns & General
  'Flange length': '플랜지 길이',
  'Bend radius': '굽힘 반지름',
  'Bend angle': '굽힘 각도',
  Gap: '간격',
  Clearance: '클리어런스',
  Allowance: '여유값',
  Tolerance: '공차',
  Pitch: '피치',
  Lead: '리드',
  Turns: '회전 수',
  Taper: '테이퍼',
  Twist: '비틀림',
  Count: '개수',
  Spacing: '간격',
  Span: '전체 범위',
  Length: '길이',
  Distance: '거리',
  Start: '시작',
  End: '끝',
  Profile: '프로파일',
  Target: '대상',
  Tool: '도구',
  Direction: '방향',
  Side: '측면',
  Scale: '축척',
  Rotation: '회전',
  Stepover: '스텝오버',
  'Thread pitch': '나사 피치',
  Width: '너비',
  Depth: '깊이',
  Height: '높이',
  Radius: '반지름',
  Diameter: '지름',
  Angle: '각도',
  Thickness: '두께',
  'Corner X': '모서리 X',
  'Corner Y': '모서리 Y',
  'Centre X': '중심 X',
  'Centre Y': '중심 Y',
  'Centre Z': '중심 Z',
  'Center X': '중심 X',
  'Center Y': '중심 Y',
  'Center Z': '중심 Z',
  'Entry face': '진입 면',
  Copies: '배열 방식',
  Type: '유형',
  Ends: '깊이 조건',
  Axis: '회전축',
  'Axis offset': '축 오프셋',
  'Ring radius': '링 반지름',
  'Tube radius': '튜브 반지름',
  'Major radius': '장반경',
  'Minor radius': '단반경',
  'Drill direction': '가공 방향',
});

export const NODE_CHOICE_LABEL_EXTRA_KO: Readonly<Record<string, string>> = Object.freeze({
  Custom: '사용자 지정',
  'Top face': '윗면',
  'Bottom face': '아랫면',
  'Trim away': '잘라내기',
  Keep: '유지',
  'Keep both': '둘 다 유지',
  'Keep first': '첫 번째 유지',
  'Keep second': '두 번째 유지',
  Remove: '제거',
  'Cut through': '관통 절단',
  'Through all': '전체 관통',
  'Up to face': '면까지',
  Blind: '지정 깊이',
  Solid: '솔리드',
  Surface: '곡면',
  Sheet: '시트',
  Both: '양쪽',
  'Both sides': '양방향',
  Left: '왼쪽',
  Right: '오른쪽',
  Up: '위쪽',
  Down: '아래쪽',
  Inside: '안쪽',
  Outside: '바깥쪽',
  Union: '합집합',
  Subtract: '차집합',
  Intersect: '교집합',
  Add: '추가',
  Cut: '절단',
  Join: '결합',
  'New body': '새 바디',
  Normal: '정방향',
  Reverse: '역방향',
  Single: '단일',
  Symmetric: '대칭',
  Auto: '자동',
  Manual: '수동',
  None: '없음',
  Linear: '선형',
  Circular: '원형',
  Radial: '방사형',
  Clockwise: '시계 방향',
  'Counter-clockwise': '반시계 방향',
  Flat: '평면',
  Round: '둥근형',
  Chamfered: '모따기형',
  Sharp: '날카로운 모서리',
  Metric: '미터법',
  Standard: '표준',
  Fine: '가는 나사',
  Coarse: '굵은 나사',
  Through: '관통',
  'To a depth': '지정 깊이',
  'One hole': '단일 구멍',
  'Bolt circle': '원형 볼트 배열',
  Grid: '격자 배열',
  Counterbore: '카운터보어',
  Countersink: '카운터싱크',
  Tapped: '탭 나사',
  Simple: '일반 구멍',
  Clearance: '클리어런스 홀',
});

export const NODE_FIELD_HINT_EXTRA_KO: Readonly<Record<string, string>> = Object.freeze({
  none: '없음',
  'whole face': '면 전체',
  auto: '자동',
  copied: '복사됨',
  'a chain': '체인 선택',
  unlimited: '제한 없음',
  'through all': '전체 관통',
  flush: '동일 면',
  sharp: '날카로운 모서리',
});

/**
 * Longest-first ordered feature-tree label prefixes so compound labels such as
 * `Spur gear M2 Z20`, `Extrude surface 20`, and `Sheet plate T1.5` translate cleanly
 * while preserving numeric/code suffixes verbatim.
 */
export const TREE_FEATURE_PREFIX_KO: readonly (readonly [string, string])[] = Object.freeze([
  ['Base feature', '기본 피처'],
  ['Extrude surface', '곡면 돌출'],
  ['Revolve surface', '곡면 회전'],
  ['Sweep surface', '곡면 스윕'],
  ['Loft surface', '곡면 로프트'],
  ['Offset surface', '곡면 오프셋'],
  ['Ruled surface', '직선 곡면'],
  ['Patch surface', '패치 곡면'],
  ['Extend surface', '곡면 연장'],
  ['Thicken surface', '곡면 두께 주기'],
  ['Trim surface', '곡면 자르기'],
  ['Sew surface', '곡면 봉합'],
  ['Surface emboss', '곡면 엠보스'],
  ['Mounting boss', '마운팅 보스'],
  ['Sheet plate', '판금 플레이트'],
  ['Sheet metal', '판금'],
  ['Edge flange', '모서리 플랜지'],
  ['Corner relief', '코너 릴리프'],
  ['Spur gear', '스퍼 기어'],
  ['Helical gear', '헬리컬 기어'],
  ['Bevel gear', '베벨 기어'],
  ['Worm gear', '웜 기어'],
  ['Linear pattern', '선형 패턴'],
  ['Circular pattern', '원형 패턴'],
  ['Curve pattern', '곡선 패턴'],
  ['Driven sketch', '구동 스케치'],
  ['Thin extrude', '얇은 돌출'],
  ['Face fillet', '면 필렛'],
  ['Full round', '풀 라운드'],
  ['Boundary fill', '경계 채우기'],
  ['Split bed', '베드 분할'],
  ['Lip and groove', '립과 그루브'],
  ['Snap fit', '스냅핏'],
  ['Counterbore', '카운터보어'],
  ['Countersink', '카운터싱크'],
  ['Unstitch', '분리'],
  ['Thicken', '두께 주기'],
  ['Extrude', '돌출'],
  ['Revolve', '회전'],
  ['Sweep', '스윕'],
  ['Loft', '로프트'],
  ['Fillet', '필렛'],
  ['Chamfer', '모따기'],
  ['Shell', '쉘'],
  ['Hole', '구멍'],
  ['Draft', '구배'],
  ['Flange', '플랜지'],
  ['Gusset', '거셋'],
  ['Louver', '루버'],
  ['Dimple', '딤플'],
  ['Bead', '비드'],
  ['Hem', '헴'],
  ['Jog', '조그'],
  ['Bend', '굽힘'],
  ['Mirror', '대칭'],
  ['Boolean', '부울'],
  ['Union', '합집합'],
  ['Subtract', '차집합'],
  ['Intersect', '교집합'],
  ['Split', '분할'],
  ['Pipe', '파이프'],
  ['Rib', '리브'],
  ['Web', '웹'],
  ['Boss', '보스'],
  ['Rack', '래크'],
  ['Pinion', '피니언'],
  ['Keyway', '키홈'],
  ['Groove', '그루브'],
  ['Thread', '나사'],
  ['Knurl', '널링'],
  ['Dome', '돔'],
  ['Vent', '통풍구'],
  ['Patch', '패치'],
  ['Trim', '자르기'],
  ['Sew', '봉합'],
  ['Cap', '캡'],
  ['Sketch', '스케치'],
  ['Move', '이동'],
  ['Rotate', '회전'],
  ['Scale', '축척'],
  ['Align', '정렬'],
  ['Duplicate', '복제'],
  ['Hollow', '속 비우기'],
  ['Lattice', '래티스'],
  ['Cylinder', '원기둥'],
  ['Sphere', '구'],
  ['Cone', '원뿔'],
  ['Torus', '토러스'],
  ['Tube', '튜브'],
  ['Wedge', '쐐기'],
  ['Prism', '각기둥'],
  ['Coil', '코일'],
  ['Box', '박스'],
]);

export const PREREQ_BADGE_KO: Readonly<Record<string, string>> = Object.freeze({
  Lib: '라이브',
  'Sk/F': '스케/면',
  Loop: '루프',
  Part: '파트',
  Frame: '프레임',
  Face: '면',
  Flat: '평면',
  Shaft: '축',
  'Ed/Sk': '모/스케',
  Sk: '스케치',
  Edge: '모서리',
  Solid: '솔리드',
  Surf: '곡면',
  Body: '바디',
  Sel: '선택',
  '2+': '2+',
  '3+': '3+',
  '2+B': '2+B',
});

export const ISSUE719_BATCH3_TABLES = Object.freeze({
  field: { en: Object.freeze({} as Readonly<Record<string, string>>), ko: NODE_FIELD_LABEL_EXTRA_KO },
  choice: { en: Object.freeze({} as Readonly<Record<string, string>>), ko: NODE_CHOICE_LABEL_EXTRA_KO },
  hint: { en: Object.freeze({} as Readonly<Record<string, string>>), ko: NODE_FIELD_HINT_EXTRA_KO },
  badge: { en: Object.freeze({} as Readonly<Record<string, string>>), ko: PREREQ_BADGE_KO },
  openSheet: { en: 'open sheet', ko: '열린 시트' },
});

export function translateNodeFieldLabel(locale: StudioLocale, label: string): string {
  return ISSUE719_BATCH3_TABLES.field[locale][label] ?? label;
}

export function translateNodeChoiceLabel(locale: StudioLocale, label: string): string {
  return ISSUE719_BATCH3_TABLES.choice[locale][label] ?? label;
}

export function translateNodeFieldHint(locale: StudioLocale, hint: string): string {
  return ISSUE719_BATCH3_TABLES.hint[locale][hint] ?? hint;
}

export function translatePrereqBadge(locale: StudioLocale, badge: string): string {
  return ISSUE719_BATCH3_TABLES.badge[locale][badge] ?? badge;
}

export function translateOpenSheetBadge(locale: StudioLocale): string {
  return ISSUE719_BATCH3_TABLES.openSheet[locale];
}

export function formatTreeFeatureLabel(rawLabel: string, locale: StudioLocale): string {
  const table = { en: null as readonly (readonly [string, string])[] | null, ko: TREE_FEATURE_PREFIX_KO }[locale];
  if (!table || !rawLabel) return rawLabel;
  for (const [enPrefix, koPrefix] of table) {
    if (rawLabel === enPrefix) return koPrefix;
    if (rawLabel.startsWith(`${enPrefix} `)) {
      return `${koPrefix}${rawLabel.slice(enPrefix.length)}`;
    }
    if (rawLabel.startsWith(`${enPrefix}(`)) {
      return `${koPrefix}${rawLabel.slice(enPrefix.length)}`;
    }
    if (rawLabel.startsWith(`${enPrefix} (`)) {
      return `${koPrefix}${rawLabel.slice(enPrefix.length)}`;
    }
    if (rawLabel.startsWith(`${enPrefix}:`)) {
      return `${koPrefix}${rawLabel.slice(enPrefix.length)}`;
    }
  }
  return rawLabel;
}

export const HUD_FACE_LABEL_KO: Readonly<Record<string, string>> = Object.freeze({
  'Top face': '윗면',
  'Bottom face': '아랫면',
  'Front face': '앞면',
  'Back face': '뒷면',
  'Left face': '왼쪽 면',
  'Right face': '오른쪽 면',
  'Floor face': '바닥면',
  'Planar face': '평면',
  'Curved face': '곡면',
  Face: '면',
  'Hole wall': '구멍 벽면',
  'Start cap': '시작 캡',
  'End cap': '끝 캡',
  Cap: '캡',
  'Cap profile': '캡 프로파일',
  Profile: '프로파일',
  'Mounting boss': '마운팅 보스',
});

const HUD_FACE_TABLES: Readonly<Record<StudioLocale, Readonly<Record<string, string>> | null>> = Object.freeze({
  en: null,
  ko: HUD_FACE_LABEL_KO,
});

const UNIT_ONLY_PAREN_RE = /^(?:mm|cm|m|in|deg|°|%|N|N·mm|g|kg|Hz|s|ms)$/i;

export function translateHudFieldLabel(locale: StudioLocale, rawLabel: string): string {
  if (!HUD_FACE_TABLES[locale]) return rawLabel;
  const direct = ISSUE719_BATCH3_TABLES.field[locale][rawLabel];
  if (direct) return direct;
  const zeroMatch = /^(.*?)\s*\(0:\s*([^)]+)\)\s*$/.exec(rawLabel);
  if (zeroMatch && zeroMatch[1].trim()) {
    const base = translateNodeFieldLabel(locale, zeroMatch[1].trim());
    const zeroHint = translateNodeFieldHint(locale, zeroMatch[2].trim());
    return `${base} (0: ${zeroHint})`;
  }
  const parenMatch = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(rawLabel);
  if (parenMatch && parenMatch[1].trim()) {
    const base = translateNodeFieldLabel(locale, parenMatch[1].trim());
    const inside = parenMatch[2].trim();
    const translatedInside = UNIT_ONLY_PAREN_RE.test(inside) ? inside : translateNodeFieldHint(locale, inside);
    return `${base} (${translatedInside})`;
  }
  return rawLabel;
}

export function translateHudStepText(locale: StudioLocale, text: string): string {
  const trimmedText = text.trim();
  const bareEdges = /^(\d+)\s+edges?\.?$/i.exec(trimmedText);
  if (bareEdges) return Number(bareEdges[1]) === 1 ? studioT(locale, 'selCtx.edgeOne') : studioT(locale, 'selCtx.edgeMany', { count: bareEdges[1] });
  const bareFaces = /^(\d+)\s+faces?\.?$/i.exec(trimmedText);
  if (bareFaces) return Number(bareFaces[1]) === 1 ? studioT(locale, 'selCtx.faceOne') : studioT(locale, 'selCtx.faceMany', { count: bareFaces[1] });
  const bareBodies = /^(\d+)\s+bod(?:y|ies)\.?$/i.exec(trimmedText);
  if (bareBodies) return Number(bareBodies[1]) === 1 ? studioT(locale, 'selCtx.bodyOne') : studioT(locale, 'selCtx.bodyMany', { count: bareBodies[1] });
  const roundFace = /^(\d+)\s+edges?\s+round\s+the\s+picked\s+face\.?$/i.exec(trimmedText);
  if (roundFace) return studioT(locale, 'hud.stepText.edgesRoundPickedFace', { count: roundFace[1] });
  const roundBody = /^(\d+)\s+edges?\s+(?:round|on)\s+the\s+picked\s+body\.?$/i.exec(trimmedText);
  if (roundBody) return studioT(locale, 'hud.stepText.edgesOnPickedBody', { count: roundBody[1] });
  const faceTable = HUD_FACE_TABLES[locale];
  if (!faceTable || !text) return text;
  if (faceTable[text]) return faceTable[text];
  const translateSegment = (segment: string): string => {
    const trimmed = segment.trim();
    if (faceTable[trimmed]) return faceTable[trimmed];
    const sideMatch = /^Side(?:\s+face)?\s+(.+)$/.exec(trimmed);
    if (sideMatch) return `측면 ${sideMatch[1]}`;
    return formatTreeFeatureLabel(trimmed, locale);
  };
  return text.includes(' · ') ? text.split(' · ').map(translateSegment).join(' · ') : translateSegment(text);
}

import { t as studioT } from './studioI18n';
import type { StudioLocale } from './studioI18n';
import { HUD_FIELD_LABEL_I18N } from '../ui/hudLabelMaps';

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
  'Module (heel)': '모듈 (대단)',
  Teeth: '잇수',
  'Tooth count': '잇수',
  "Mate's teeth": '상대 기어 잇수',
  'Shaft angle Σ': '축각 Σ',
  'Pressure angle α': '압력각 α',
  '20° (ISO standard)': '20° (ISO 표준)',
  'Pitch cone angle δ': '피치 원추각 δ',
  'Face width': '치폭',
  'Pressure angle': '압력각',
  'Helix angle': '비틀림각',
  'Helix angle β': '비틀림각 β',
  'Profile shift x': '전위 계수 x',
  'Profile shift x (default 0.5: clears rack-cut pinions, D132)': '전위 계수 x (기본 0.5: 래크 절삭 피니언 간섭 방지)',
  'Keyseat ends': '키홈 끝단 형상',
  'End-milled (rounded)': '엔드밀 가공 (둥근 끝)',
  'Square': '직각 (사각 끝)',
  'Disc cutter run-out': '디스크 커터 런아웃',
  'Ring groove on step (0: none)': '스냅링 홈 위치 단 (0: 없음)',
  'Cross hole Ø (0: none)': '십자 구멍 지름 Ø (0: 없음)',
  'Cross hole at Z': '십자 구멍 Z 위치',
  'Closed and ground': '폐쇄 및 연삭',
  'Open': '개방',
  'Working load (N)': '작용 하중 (N)',
  'Working moment (N·mm)': '작용 모멘트 (N·mm)',
  'Spiral angle β': '스파이럴 각도 β',
  'Spiral angle β (0 straight; above 0: an ideal model)': '스파이럴 각도 β (0: 직선 베벨, 초과: 이상 모델)',
  'Cutter radius (0: the mean cone distance, an estimate)': '커터 반지름 (0: 평균 원추 거리, 추정치)',
  'Backlash (thinner by)': '백래시 (이두께 감소)',
  'Thinner by': '이두께 감소',
  'Axial module': '축방향 모듈',
  Starts: '줄 수',
  'Worm reference Ø': '웜 기준 지름',
  'Wheel teeth': '웜 휠 잇수',
  'Wheel face width': '웜 휠 치폭',
  'Wheel bore': '웜 휠 보어',
  'Worm bore': '웜 보어',
  'Mating worm starts': '맞물림 웜 줄 수',
  'Mating worm Ø': '맞물림 웜 지름',
  'Quads along X': 'X 방향 쿼드 수',
  'Quads along Y': 'Y 방향 쿼드 수',
  'Chain row': '체인 규격 행',
  'Belt row': '벨트 규격 행',
  'Tip Ø (prefilled ¾ of the way to the point)': '이끝원 지름 (권장값 자동 입력)',
  'Tooth width': '치폭',
  "Seat Ø (at least the roller's)": '시트 지름 (롤러 지름 이상)',
  // Shaft, Bearing & Fastener (#1810, #1996)
  Steps: '단 수',
  'Shoulder fillets': '어깨 필렛',
  'Shoulder fillets (0: none)': '어깨 필렛 (0: 없음)',
  'End chamfers': '끝단 모따기',
  'End chamfers (0: none)': '끝단 모따기 (0: 없음)',
  'Keyseat on step': '키홈 위치 단',
  'Keyseat on step (0: none)': '키홈 위치 단 (0: 없음)',
  'Keyseat width (estimate)': '키홈 폭 (추정치)',
  'Keyseat depth t1 (estimate)': '키홈 깊이 t1 (추정치)',
  'Keyseat length': '키홈 길이',
  "Keyseat from the step's start": '단 시작점으로부터 키홈 거리',
  'Disc cutter radius': '디스크 커터 반지름',
  'Groove Ø (estimate)': '홈 지름 Ø (추정치)',
  'Groove width (estimate)': '홈 폭 (추정치)',
  "Groove from the step's start": '단 시작점으로부터 홈 거리',
  'Cross hole Ø': '십자 구멍 지름 Ø',
  'Cross hole angle': '십자 구멍 각도',
  // Mesh Reverse (#1997, #1994)
  'Planar angle': '평면 판정 각도',
  'Smooth angle': '곡면 부드러움 각도',
  'Unrecognized regions': '미인식 영역',
  'Bearing row': '베어링 규격 행',
  'On step': '배치 단',
  'Against the shoulder at': '어깨 맞닿음 기준',
  "The step's end": '단의 끝',
  "The step's start": '단의 시작',
  Housing: '하우징',
  'Shaft seat class': '축 끼워맞춤 등급',
  'Housing seat class': '하우징 끼워맞춤 등급',
  Part: '부품',
  Thread: '나사 표현',
  Joint: '결합 방식',
  'On its own': '단독 배치',
  'Cosmetic (drawn)': '표기용 (간략)',
  'Seat at Z': '안착 위치 Z',
  Insert: '삽입 위치',
  'Into this part': '현재 파트에 삽입',
  Hole: '구멍',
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
  'Bend face': '굽힘면',
  'pick one cylindrical bend face of a sheet body': '판금 바디의 원통형 굽힘면 1개를 선택하세요',
  'Pick one cylindrical bend face of a sheet-metal body.': '판금 바디의 원통형 굽힘면 1개를 선택하세요.',
  'pick a planar face of a sheet body': '판금 바디의 평면 1개를 선택하세요',
  'Mounting boss': '마운팅 보스',
  'Boss height': '보스 높이',
  'Boss Ø': '보스 지름',
  'Base Ø': '바닥 지름',
  'Top Ø': '상단 지름',
  'Outer Ø': '외경 Ø',
  'Inner Ø': '내경',
  'Hole Ø': '구멍 지름',
  'Screw Ø': '나사 지름',
  'Counterbore Ø': '카운터보어 지름',
  'Through-hole Ø': '관통 구멍 지름',
  'Countersink Ø': '카운터싱크 지름',
  'Head height': '머리 높이',
  'Seat depth': '시트 깊이',
  'Rib thickness': '리브 두께',
  'Wall thickness': '벽 두께',
  'Wall': '벽 두께',
  'Tip radius': '끝 반지름',
  'Draft angle': '기울기 각도',
  Draft: '기울기',
  Fillet: '필렛',
  Chamfer: '모따기',
  // Trim / Sew / Surface
  Mode: '모드',
  'Trim away': '잘라낼 영역',
  'Trim side': '자르기 방향',
  'Keep side': '유지 방향',
  Keep: '유지',
  'Offset': '오프셋',
  'Position by': '위치 기준',
  'Ratio t': '비율 t',
  'Measure from': '측정 시작점',
  Extension: '연장 거리',
  'Cut through': '관통 절단',
  'Fillet (square / gusset)': '필렛 (직각 / 거셋)',
  'Groove (mitre)': '그루브 (마이터)',
  'Corner (end cap)': '코너 (엔드 캡)',
  'Through all': '전체 관통',
  'Top face': '윗면',
  'Bottom face': '아랫면',
  'Top · +Z': '윗면 · +Z',
  'Bottom · −Z': '아랫면 · −Z',
  'Reflected body only': '대칭 바디만 유지',
  'Double-D flats': '더블-D 플랫',
  'Single D-flat': '싱글 D-플랫',
  'Keyed round': '키홈 원형',
  'Raised pad': '돌출 패드',
  'Pocket recess': '오목 포켓',
  'Stepped rim': '단차 테두리',
  'USB-C receptacle': 'USB-C 리셉터클',
  'RJ45 modular jack': 'RJ45 모듈러 잭',
  'USB-C receptacle (estimate)': 'USB-C 리셉터클 (추정치)',
  'RJ45 modular jack (estimate)': 'RJ45 모듈러 잭 (추정치)',
  'Lanced bridge': '랜스 브리지',
  Embossed: '엠보싱',
  Custom: '사용자 지정',
  Flip: '반전',
  'Flip normal': '법선 반전',
  Reverse: '반대 방향',
  'Both sides': '양방향',
  Symmetric: '대칭',
  Merge: '병합',
  'Cap ends': '양끝 막기',
  Closed: '닫힘',
  'Allow open surface': '열린 곡면 봉합 허용',
  'Yes (keep open sheet if unclosed)': '예 (열린 곡면 유지)',
  'No (require closed solid)': '아니오 (닫힌 솔리드 필수)',
  Yes: '예',
  No: '아니오',
  // Sheet metal & Patterns & General
  'Flange length': '플랜지 길이',
  'Bend radius': '굽힘 반지름',
  'Bend radius (inner)': '내부 굽힘 반지름',
  'Bend angle': '굽힘 각도',
  // Sheet metal forming 5 panels (#1546) & Lofted Flange (#1541)
  Edge: '모서리',
  'Hem type': '헴 유형',
  'Step offset': '단차 오프셋',
  'Return length': '복귀 길이',
  'Leg 1 length': '다리 1 길이',
  'Leg 2 length': '다리 2 길이',
  Gussets: '거셋 개수',
  'Offset along bend': '굽힘선 방향 오프셋',
  'Fillet radius': '필렛 반지름',
  'End condition': '끝단 형태',
  'Inner diameter': '내경',
  'Collar height': '칼라 높이',
  'Root flare': '루트 플레어',
  Collars: '칼라 개수',
  'Base width / Ø': '바닥 폭 / 지름',
  'Base depth': '바닥 깊이',
  'Top Ø / width': '상단 지름 / 폭',
  Transition: '전이 형상',
  Forming: '성형 방식',
  'Facets / corner': '모서리 분할 수',
  'Seam gap': '이음매 간격',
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
  Sections: '단면',
  Ruled: '직선 보간',
  Smooth: '부드럽게',
  'Smooth (through the middle sections)': '부드럽게 (중간 단면 통과)',
  Guide: '가이드 곡선',
  'Second guide': '두 번째 가이드 곡선',
  'Guide (copied)': '가이드 곡선',
  'Second guide (copied)': '두 번째 가이드 곡선',
  Target: '대상',
  Tool: '도구',
  Direction: '방향',
  Side: '방향',
  Scale: '크기 조절',
  Rotation: '회전',
  Stepover: '스텝오버',
  'Thread pitch': '나사 피치',
  Width: '너비',
  Depth: '깊이',
  Height: '높이',
  Radius: '반지름',
  Diameter: '지름',
  Angle: '각도',
  'Angle 2': '각도 2',
  'Neutral coordinate': '중립 / 분할 좌표',
  Normal: '법선',
  'Scale type': '크기 조절 방식',
  Factor: '배율',
  'K-factor': 'K-팩터',
  'K-factor (0.5: estimate)': 'K-팩터 (0.5: 추정값)',
  'Scale X': 'X 배율',
  'Scale Y': 'Y 배율',
  'Scale Z': 'Z 배율',
  'TPMS type': 'TPMS 유형',
  Cell: '셀 크기',
  'Band k': '벽 두께 계수 k',
  Thickness: '두께',
  'Corner X': '모서리 X',
  'Corner Y': '모서리 Y',
  'Centre X': '중심 X',
  'Tangent offset': '접선 오프셋',
  'Axial offset': '축 방향 오프셋',
  'Pivot X': '기준점 X',
  'Pivot Y': '기준점 Y',
  'Pivot Z': '기준점 Z',
  'Centre Y': '중심 Y',
  'Centre Z': '중심 Z',
  'Center X': '중심 X',
  'Center Y': '중심 Y',
  'Center Z': '중심 Z',
  'Entry face': '진입 면',
  Copies: '배열 방식',
  Type: '유형',
  Ends: '깊이 조건',
  'Spring ends': '끝단 형식',
  'Tool tip radius': '공구 끝 반지름',
  Root: '이뿌리',
  Axis: '회전축',
  'Axis offset': '축 오프셋',
  'Ring radius': '링 반지름',
  'Tube radius': '튜브 반지름',
  'Major radius': '장반경',
  'Minor radius': '단반경',
  'Drill direction': '가공 방향',
  'Base radius': '하단 반지름',
  'Top radius': '상단 반지름',
  'Outer radius': '외부 반지름',
  'Inner radius': '내부 반지름',
  Sides: '측면',
  'Across flats': '이폭 거리',
  'Across flats / D-span': '이폭 / D-폭',
  'Mount holes Ø': '장착 구멍 Ø',
  'Mount holes Ø (0: none)': '장착 구멍 Ø (0: 없음)',
  'Mount hole spacing': '장착 구멍 간격',
  'Cut depth': '절삭 깊이',
  'Cut depth (0 = through)': '절삭 깊이 (0 = 관통)',
  'Cut depth (0: through)': '절삭 깊이 (0: 관통)',
  'Bore diameter': '내경 지름',
  'Width / Ø': '너비 / 지름',
  'Height / depth': '높이 / 깊이',
  'Corner radius': '모서리 반지름',
  'Rim width': '테두리 너비',
  'Recess depth': '오목 깊이',
  'Key width': '키 폭',
  'Key depth': '키 깊이',
  'Slot width': '슬롯 너비',
  'Rail height': '레일 높이',
  'Rail width': '레일 폭',
  'Lead-in': '진입부 길이',
  'Polygon prism': '다각 기둥',
  'Step roll-over': '단차 롤오버',
  'Keep top edge': '상단 모서리 유지',
  'Face overflow': '면 오버플로',
  'Corner solution': '코너 해법',
  Plane: '기준 평면',
  'Plane at': '평면 위치',
  'Spread over': '배열 범위',
  'Axis at X': '축 중심 X',
  'Axis at Y': '축 중심 Y',
  'Axis at Z': '축 중심 Z',
  Neutral: '중립면',
  Pull: '기울기 방향',
  'Neutral plane': '중립 평면',
  'Body end': '바디 끝단',
  'Picked edge': '선택된 모서리',
  Result: '결과',
  Operation: '연산',
  'Target body': '대상 바디',
  'Tool body': '도구 바디',
  'Keep tool body': '도구 바디 유지',
  'Clearance offset': '여유 오프셋',
  'Split tool': '절단 도구',
  'Sketch index': '절단 스케치',
  'Surface body': '절단 곡면',
  'Output side': '출력 방향',
  At: '위치',
  'Guide curve': '가이드 곡선',
  'Second guide curve': '두 번째 가이드 곡선',
  'Current copied guide': '현재 복사된 가이드',
  'Spacing mode': '배치 방식',
  'Ratios (0..1)': '비율 (0..1)',
  'Start offset': '시작 오프셋',
  'End offset': '끝 오프셋',
  Orientation: '방향',
  'Host face': '기준 면',
  'Bank angle': '비틀림 각도',
  // Thread, Dome, Knurl, Crush Rib (#1373)
  'Clearance on a bolt': '볼트 클리어런스',
  Hand: '나사 방향',
  From: '시작 위치',
  'Lead-in offset': '진입 오프셋',
  'Flank angle': '나사산 각도',
  'Flank angle (60° ISO, 90° print)': '나사산 각도 (60° ISO, 90° 출력)',
  'ISO class': 'ISO 공차 등급',
  'ISO class (e.g. 6g, 6H)': 'ISO 공차 등급 (예: 6g, 6H)',
  'Nominal Ø': '호칭 지름',
  'Relief groove': '릴리프 홈',
  'Length (0: whole face)': '길이 (0: 전체 면)',
  'Length (0: auto)': '길이 (0: 자동)',
  'Rim inset': '테두리 안쪽 여백',
  Attachment: '부착 위치',
  Style: '스타일',
  Pattern: '패턴',
  'Entry end': '진입 끝단',
  Protrusion: '돌출 높이',
  'Base width': '바닥 폭',
  'Lead-in chamfer': '진입 모따기',
  Ribs: '리브 개수',
  // Surface Extrude / Trim / Extend / Boundary Fill / Emboss (#1373)
  'Extrude axis': '돌출 축',
  'Second side': '반대 방향 길이',
  'Plane normal (when 1 body)': '평면 법선 (단일 바디 시)',
  'Plane offset': '평면 오프셋',
  'Flip direction': '방향 반전',
  // Modeling fields (#1587, #1592)
  'In a row': '직선 배열',
  'On a circle': '원형 배열',
  'Step X': 'X 간격',
  'Step Y': 'Y 간격',
  'Circle centre X': '원 중심 X',
  'Circle centre Y': '원 중심 Y',
  'Total depth': '전체 깊이',
  'Cylindrical depth': '원통 깊이',
  'Drill point angle': '드릴 끝 각도',
  'Counterbore depth': '카운터보어 깊이',
  'Distance 1': '거리 1',
  'Distance 2': '거리 2',
  'Distance & angle': '거리 및 각도',
  'Angle 1': '각도 1',
  'Curvature (G2)': '곡률 연속 (G2)',
  'Start radius': '시작 반지름',
  'End radius': '끝 반지름',
  'Other side': '반대 방향',
  'End cap': '끝단 막음',
  'Contact Stop': '접촉 정지',
  'To X': '목표 X',
  'To Y': '목표 Y',
  'To Z': '목표 Z',
  Region: '영역',
  'Resize cylinder': '원통 크기 조정',
  'New radius': '새 반지름',
  'Axis X': '축 X',
  'Axis Y': '축 Y',
  'Axis Z': '축 Z',
  'Rail revolve': '레일 회전',
  'Profile along rail': '레일 따라 프로파일',
  'Scale mode': '스케일 모드',
  'Reference radius': '기준 반지름',
  'Center peak': '중심 높이',
  'U crown': 'U 크라운',
  'V crown': 'V 크라운',
  'Width (U)': '너비 (U)',
  'Depth (V)': '깊이 (V)',
  'Cell shape': '셀 형상',
  'Cell size': '셀 크기',
  'Wall width': '벽 폭',
  'Wall / rib width': '벽 / 리브 폭',
  'Boundary clip': '경계 클리핑',
  'Min web': '최소 웹 두께',
  'Pitch X': '피치 X',
  'Pitch Y': '피치 Y',
  'Row stagger': '행 엇갈림',
  Corners: '모서리 처리',
  'Dir X': '방향 X',
  'Dir Y': '방향 Y',
  'Dir Z': '방향 Z',
  'Normal X': '법선 X',
  'Normal Y': '법선 Y',
  'Normal Z': '법선 Z',
  'Boundary side (if no edges)': '경계 변 (모서리 미선택 시)',
  'Boundary side': '경계 방향',
  'Bead type': '비드 유형',
  'Custom bed size (X×Y×Z)': '사용자 지정 베드 크기 (X×Y×Z)',
  'Open belt (standard)': '오픈 벨트 (표준)',
  'Belt layout': '벨트 구성',
  'Bed X': '베드 X',
  'Bed Y': '베드 Y',
  'Bed Z': '베드 Z',
  Cells: '셀 선택',
  'Cap plane': '캡 평면',
  Source: '소스',
  Text: '텍스트',
  'Font file': '글꼴 파일',
  'Text size': '글자 크기',
  Tracking: '자간',
  'Origin X': '원점 X',
  'Origin Y': '원점 Y',
  'Curve tolerance': '곡선 공차',
  Projection: '투영 방식',
  'Tangent chain': '접선 체인',
  'Offset X': '오프셋 X',
  'Offset Y': '오프셋 Y',
  'Rotation (deg)': '회전 (도)',
  'Dir X (0 = auto)': '방향 X (0 = 자동)',
  'Dir Y (0 = auto)': '방향 Y (0 = 자동)',
  'Dir Z (0 = auto)': '방향 Z (0 = 자동)',
  'Name (optional)': '이름 (선택)',
  'Target sheet': '대상 곡면',
  'Coil diameter': '코일 지름',
  Revolutions: '회전수',
  'Section size': '단면 크기',
  'Taper angle': '테이퍼 각도',
  Handedness: '감김 방향',
  'Edit Coil': '코일 편집',
  'Edit Torus': '토러스 편집',
  'Edit Sphere': '구 편집',
  'Edit Cone': '원뿔 편집',
  // Frames, Frame Members, End Cap, Gusset, Weld Bead (#1391)
  Skeleton: '골격',
  Section: '단면',
  'Width (X)': '너비 (X)',
  'Depth (Y)': '깊이 (Y)',
  'Height (Z)': '높이 (Z)',
  'At X': '위치 X',
  'At Y': '위치 Y',
  'At Z': '위치 Z',
  'Branch endpoint Z offset': '분기 끝점 Z 오프셋',
  'Outer corner radius (estimate)': '외부 모서리 반지름 (추정)',
  'Outer corner radius': '외부 모서리 반지름',
  'Bore corner radius': '내부 모서리 반지름',
  'Root radius (estimate)': '루트 반지름 (추정)',
  'Toe radius (estimate)': '토우 반지름 (추정)',
  'Leg along x': 'X 방향 다리 길이',
  'Leg along y': 'Y 방향 다리 길이',
  Web: '웨브 두께',
  'Flange thickness at overhang midpoint': '플랜지 두께 (돌출 중앙)',
  'Flange slope (rise/run)': '플랜지 기울기 (높이/밑변)',
  Size: '규격',
  'Lines through': '기준선 통과 위치',
  'Line through': '기준선 통과 위치',
  Roll: '회전 (롤)',
  'Corners (two members)': '코너 접합 (2부재)',
  'Three or more members': '다중 부재 접합 (3부재 이상)',
  'T-joints': 'T자 접합',
  'Weld end gap': '용접 끝단 간격',
  'Plate width': '플레이트 너비',
  'Plate length': '플레이트 길이',
  'Bolt pattern': '볼트 배열',
  '4-bolt corner': '4볼트 모서리',
  'Bolt hole Ø': '볼트 구멍 지름 Ø',
  'Edge margin': '모서리 여유 거리',
  'Separate weldment': '별도 용접품 (독립 바디 유지)',
  'Separate weldment (keep plate as its own body)': '별도 용접품 (플레이트를 독립 바디로 유지)',
  'Separate weldment (own body)': '별도 용접품 (독립 바디)',
  'Joint notch': '접합부 노치',
  'Notch joint point (0: automatic; 1: first point)': '노치 접합점 (0: 자동, 1: 첫 번째 점)',
  'Hole saw diameter': '홀쏘 지름',
  'Hole saw offset (through axis × branch inward)': '홀쏘 오프셋 (관통축 × 분기 내측)',
  'V notch depth': 'V 노치 깊이',
  'V included angle': 'V 노치 끼인각',
  'Member path': '부재 경로',
  'Start X': '시작 X',
  'Start Y': '시작 Y',
  'Start Z': '시작 Z',
  'End X': '끝 X',
  'End Y': '끝 Y',
  'End Z': '끝 Z',
  'Arc center X': '호 중심 X',
  'Arc center Y': '호 중심 Y',
  'Arc center Z': '호 중심 Z',
  'Through point X': '통과점 X',
  'Through point Y': '통과점 Y',
  'Through point Z': '통과점 Z',
  'Bend corner X': '굽힘 모서리 X',
  'Bend corner Y': '굽힘 모서리 Y',
  'Bend corner Z': '굽힘 모서리 Z',
  Fit: '결합 방식',
  'Leg along the first member': '첫 번째 부재 다리 길이',
  'Leg along the second member': '두 번째 부재 다리 길이',
  'Corner clip (0: none)': '모서리 절단 (0: 없음)',
  "Off the members' plane": '부재 평면 오프셋',
  'Leg size': '용접 각장',
  'Inner bore fillet': '내부 보어 필렛',
  // Project Curve (#1391)
  'Projection mode': '투영 모드',
  'Direction X': '방향 X',
  'Direction Y': '방향 Y',
  'Direction Z': '방향 Z',
  'Boundary handling': '경계 처리',
  // Sheet metal flange / corner relief (#1397, #1406)
  'Corner overlap': '코너 겹침',
  'Corner gap': '코너 간격',
  'Overlap ratio': '겹침 비율',
  Shape: '형상',
  // Construction planes, Plastic Boss/Snap-Fit, Surface, SubD (#1395)
  'Reference plane': '참조 평면',
  'Reference plane / face': '기준 평면 / 면',
  'Tilt X': '기울기 X',
  'Tilt Y': '기울기 Y',
  'First direction': '1차 방향',
  'First spacing': '1차 간격',
  'First count': '1차 개수',
  'Second direction': '2차 방향',
  'Second spacing': '2차 간격',
  'Second count': '2차 개수',
  'Pilot hole Ø': '파일럿 구멍 Ø',
  'Hole depth': '구멍 깊이',
  'Radial ribs': '방사형 리브 수',
  'Rib height': '리브 높이',
  'Rib length': '리브 길이',
  'Rib angle': '리브 각도',
  'Beam length': '빔 길이',
  'Base thickness': '밑면 두께',
  'Tip thickness': '끝단 두께',
  'Hook undercut': '후크 언더컷',
  'Entry angle': '진입 각도',
  'Retention angle': '걸림 각도',
  'Hook direction': '후크 방향',
  'Rim face': '테두리 면',
  'Lip height': '립 높이',
  'Lip thickness': '립 두께',
  'Lip (raised)': '립 (돌출)',
  'Groove (recessed)': '홈 (오목)',
  'Inner wall': '안쪽 벽',
  'Outer wall': '바깥쪽 벽',
  'Spar width': '살대 너비',
  Surfaces: '곡면',
  'Tolerance (0: automatic)': '공차 (0: 자동)',
  'Position U': '위치 U',
  'Position V': '위치 V',
  'Centre U': '중심 U',
  'Centre V': '중심 V',
  'Refinement steps': '세분화 단계',
  Extent: '범위',
  Divisions: '분할 수',
  // Sheet Metal & Mesh Labs (#1401)
  Corner: '코너',
  'Keep %': '유지 비율 (%)',
  'Target triangles': '목표 삼각형 수',
  'Max error': '최대 오차',
  'Max error (0: none)': '최대 오차 (0: 없음)',
  'Crease angle': '주름 각도',
  'Crease angle (0: regions only)': '주름 각도 (0: 영역만)',
  Voxel: '복셀 크기',
  'Drain Ø': '배출구 지름',
  'Convert mesh to B-Rep': '메시 → B-Rep 변환',
  // Bed Split (#1416)
  Printer: '프린터',
  Connector: '연결 방식',
  'Pin Ø': '핀 지름 (Ø)',
  'Pin length': '핀 길이',
  'Per cut': '절단면당 개수',
  'Fit (radial)': '끼워맞춤 여유 (반경)',
  'Wall round a bore': '보어 주변 벽 두께',
  // Direct Face Edit: Split Face & Defeature (#1417)
  'Split by': '분할 기준',
  'Pull axis': '탈형 축',
  'Pull X': '탈형 X',
  'Pull Y': '탈형 Y',
  'Pull Z': '탈형 Z',
  'Max hole Ø (0: keep)': '최대 구멍 Ø (0: 유지)',
  'Max fillet R (0: keep)': '최대 필렛 R (0: 유지)',
  'Max chamfer W (0: keep)': '최대 모따기 W (0: 유지)',
  'Max pocket depth (0: keep)': '최대 포켓 깊이 (0: 유지)',
  'Max boss Ø (0: keep)': '최대 보스 Ø (0: 유지)',
  'Keep selected faces': '선택한 면 유지',
  'Move edge': '모서리 이동',
  // Frame Labs: Sketch path, Miter & Corner Bracket (#1438)
  'Sketch path': '스케치 경로',
  'Corner joint': '코너 접합',
  'Gusset style': '거셋 형식',
  'Bottom leg length': '하단 다리 길이',
  'Vertical leg height': '수직 다리 높이',
  'Bracket width': '브래킷 너비',
  'Gusset rib thickness': '거셋 리브 두께',
  'Slot travel (0: round)': '슬롯 이동 거리 (0: 원형)',
  'Holes per leg': '다리당 구멍 수',
  // Fill / Path cut pattern & Box/Draft extras (#1662, #1976)
  'Region snapshot': '영역 스냅샷',
  'Border margin': '테두리 여백',
  Path: '경로',
  Along: '방향',
  Rail: '레일',
  Output: '출력 형식',
  Chain: '체인',
  'Re-pick': '다시 선택',
  'Reference X': '기준 X',
  'Reference Y': '기준 Y',
  'X spacing': 'X 간격',
  'Y spacing': 'Y 간격',
  Columns: '열 수',
  Rows: '행 수',
  'Height Z': '높이 Z',
});

export const NODE_CHOICE_LABEL_EXTRA_KO: Readonly<Record<string, string>> = Object.freeze({
  'Double-D flats': '더블-D 플랫',
  'Single D-flat': '싱글 D-플랫',
  'Keyed round': '키홈 원형',
  'Raised pad': '돌출 패드',
  'Pocket recess': '오목 포켓',
  'Stepped rim': '단차 테두리',
  'USB-C receptacle': 'USB-C 리셉터클',
  'RJ45 modular jack': 'RJ45 모듈러 잭',
  'USB-C receptacle (estimate)': 'USB-C 리셉터클 (추정치)',
  'RJ45 modular jack (estimate)': 'RJ45 모듈러 잭 (추정치)',
  'Lanced bridge': '랜스 브리지',
  Embossed: '엠보싱',
  Custom: '사용자 지정',
  'Right-hand': '오른나사',
  'Left-hand': '왼나사',
  Square: '사각형',
  Triangular: '삼각형',
  'Top face': '윗면',
  'Bottom face': '아랫면',
  'Top · +Z': '윗면 · +Z',
  'Bottom · −Z': '아랫면 · −Z',
  'Reflected body only': '대칭 바디만 유지',
  'Trim away': '잘라내기',
  Keep: '유지',
  'Keep both': '둘 다 유지',
  'Keep first': '첫 번째 유지',
  'Keep second': '두 번째 유지',
  Remove: '제거',
  'Cut through': '관통 절단',
  'Fillet (square / gusset)': '필렛 (직각 / 거셋)',
  'Groove (mitre)': '그루브 (마이터)',
  'Corner (end cap)': '코너 (엔드 캡)',
  'Through all': '전체 관통',
  'Up to face': '면까지',
  Blind: '지정 깊이',
  Solid: '솔리드',
  Surface: '곡면',
  'Sketch curve': '스케치 선',
  Plane: '평면',
  Sheet: '시트',
  Both: '양쪽',
  Count: '개수',
  'Spacing (mm)': '간격 (mm)',
  Ratios: '비율',
  'Follow tangent (RMF)': '접선 따라가기',
  'Keep orientation': '방향 유지',
  'Surface normal': '곡면 법선',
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
  'One body': '단일 바디',
  'Separate bodies': '개별 바디',
  Normal: '법선 방향',
  Reverse: '반대 방향',
  Single: '단일',
  Symmetric: '대칭',
  Uniform: '균일',
  'Non-uniform': '비균일',
  Auto: '자동',
  Manual: '수동',
  None: '없음',
  Linear: '선형',
  Circular: '원형',
  Radial: '방사형',
  Clockwise: '시계 방향',
  'Counter-clockwise': '반시계 방향',
  Flat: '평면',
  Round: '원형',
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
  // Thread, Dome, Knurl, Crush Rib choices (#1373)
  'The + end': '+ 끝단',
  'The − end': '− 끝단',
  'The - end': '− 끝단',
  Elliptical: '타원형',
  Spherical: '구형',
  'Convex (dome)': '볼록 (돔)',
  'Concave (dish)': '오목 (접시형)',
  Convex: '볼록',
  Concave: '오목',
  Smooth: '부드럽게',
  Faceted: '다면체',
  'Diamond (RGE)': '다이아몬드 (RGE)',
  'Straight (RAA)': '직선 (RAA)',
  'Diagonal R (RBL)': '우사선 (RBL)',
  'Diagonal L (RBR)': '좌사선 (RBR)',
  'Raised (proud)': '양각 (돌출)',
  'Cut (flush OD)': '음각 (외경 유지)',
  'Pointed (triangular)': '뾰족형 (삼각)',
  'Flat (trapezoidal)': '평면형 (사다리꼴)',
  // Surface Extrude / Trim / Offset / Ruled / Extend / Boundary Fill / Emboss choices (#1373)
  'Auto (face normal)': '자동 (면 법선)',
  'Along normal': '법선 방향',
  Flipped: '반전',
  'Outward normal': '바깥쪽 법선',
  'Flipped (inward)': '안쪽 (반전)',
  'Direction vector': '방향 벡터',
  Miter: '연귀 이음',
  Split: '분할',
  'Positive (+normal)': '양의 방향 (+법선)',
  'Negative (-normal)': '음의 방향 (−법선)',
  'Positive (+ normal)': '양의 방향 (+법선)',
  'Negative (- normal)': '음의 방향 (−법선)',
  'Outside tool': '도구 바깥쪽',
  'Inside tool': '도구 안쪽',
  'Keep both split regions': '분할된 양쪽 영역 모두 유지',
  'X plane': 'X 평면',
  'Y plane': 'Y 평면',
  'Z plane': 'Z 평면',
  'Custom vector': '사용자 지정 벡터',
  'Natural (G2 curved)': '자연 연장 (G2 곡률)',
  'Linear (G1 tangent)': '직선 연장 (G1 접선)',
  'Largest enclosed cell': '가장 큰 닫힌 셀',
  'Added outer cells': '추가된 외측 셀',
  'All enclosed cells': '모든 닫힌 셀',
  'None (bodies only)': '없음 (바디만)',
  Sketch: '스케치',
  Text: '텍스트',
  Emboss: '양각 (엠보스)',
  Deboss: '음각 (디보스)',
  'Split face': '면 분할',
  'Along sketch normal / vector': '스케치 법선 / 벡터 방향',
  'Closest surface normal': '가장 가까운 곡면 법선',
  'Wrap (arc-length equidistant)': '감싸기 (호 길이 등거리)',
  'Selected faces only': '선택한 면만',
  'Follow G1 tangent faces': 'G1 접선 면 따라가기',
  'Tangent chain': '접선 체인',
  'Single edge': '단일 모서리',
  Tapped: '탭 나사',
  Simple: '일반 구멍',
  Clearance: '클리어런스 홀',
  Strict: '엄격',
  'Auto consume': '자동 소비',
  'Current copied guide': '현재 복사된 가이드',
  Off: '끔',
  On: '켬',
  'On (tolerant)': '허용 (공차 적용)',
  'YZ (across X)': 'YZ 평면 (X 방향)',
  'XZ (across Y)': 'XZ 평면 (Y 방향)',
  'XY (across Z)': 'XY 평면 (Z 방향)',
  'Original and reflection': '원본 + 대칭 유지',
  'Reflection only': '대칭 바디만',
  'Union (Join)': '합치기 (합집합)',
  'Subtract (Cut)': '빼기 (차집합)',
  'Intersect (Overlap)': '교차 (교집합)',
  Default: '기본값',
  'Consume tool': '도구 소모',
  'Keep tool': '도구 유지',
  Distance: '지정 거리',
  'To face': '면까지',
  'Equal (45°)': '동일 거리 (45°)',
  'Two distances': '두 거리',
  Ruled: '직선 보간',
  'Smooth (through the middle sections)': '부드럽게 (중간 단면 통과)',
  'Distance and angle': '거리 및 각도',
  'Neutral plane': '중립 평면',
  'Body end': '바디 끝단',
  'Picked edge': '선택된 모서리',
  'Two-sided': '양방향',
  'Far seat': '반대쪽 자리',
  'Blind with drill point': '드릴 끝단 포함 깊이',
  Counterbored: '카운터보어',
  Countersunk: '카운터싱크',
  'Aluminium 6061': '알루미늄 6061',
  'Aluminum 6061': '알루미늄 6061',
  'Aluminium 6061-T6': '알루미늄 6061-T6',
  'Aluminum 6061-T6': '알루미늄 6061-T6',
  'Aluminium 7075': '알루미늄 7075',
  'Aluminum 7075': '알루미늄 7075',
  'Aluminium 7075-T6': '알루미늄 7075-T6',
  'Aluminum 7075-T6': '알루미늄 7075-T6',
  'Steel (mild)': '연강 (Steel)',
  'Stainless 304': '스테인리스 304',
  'Stainless Steel 304': '스테인리스강 304',
  'Stainless Steel 316': '스테인리스강 316',
  'Mild Steel': '연강 (Mild Steel)',
  'Carbon Steel': '탄소강',
  'Tool Steel': '공구강',
  'Titanium Ti-6Al-4V': '티타늄 Ti-6Al-4V',
  Brass: '황동',
  Copper: '구리',
  Bronze: '청동',
  'Cast Iron': '주철',
  'Grey cast iron': '회주철',
  ABS: 'ABS 수지',
  PLA: 'PLA 수지',
  PETG: 'PETG 수지',
  'Nylon PA12': '나일론 PA12',
  'Nylon (PA12)': '나일론 (PA12)',
  Polycarbonate: '폴리카보네이트 (PC)',
  Polypropylene: '폴리프로필렌 (PP)',
  PEEK: 'PEEK',
  'Acetal (POM)': '아세탈 (POM)',
  'Delrin (POM)': '아세탈 (POM)',
  'Standard resin (SLA)': '표준 레진 (SLA)',
  'Zinc alloy (Zamak 3 class)': '아연 합금 (Zamak 3)',
  'Aluminium die-casting alloy (A380 class)': '알루미늄 다이캐스팅 (A380)',
  'Magnesium die-casting alloy (AZ91D class)': '마그네슘 다이캐스팅 (AZ91D)',
  'Aluminium casting alloy (A356 class)': '알루미늄 주조 합금 (A356)',
  'Silicone Rubber': '실리콘 고무',
  'Oak Wood': '참나무 목재',
  Glass: '유리',
  'Carbon Fibre (CFRP)': '탄소섬유 (CFRP)',
  // Frames, Frame Members, End Cap, Weld Bead, Project Curve, Coil (#1391)
  'Table (top and legs)': '테이블 (상판 + 다리)',
  'Box (12 edges)': '박스 (12개 모서리)',
  Rectangle: '직사각형',
  'Picked edges': '선택한 모서리',
  'L (two members)': 'L자형 (2부재)',
  'T (through and branch)': 'T자형 (관통 + 분기)',
  'Rectangular tube': '사각 강관',
  'Round tube': '원형 강관',
  Angle: 'ㄱ자 형강 (앵글)',
  Channel: 'ㄷ자 형강 (채널)',
  'I/H beam': 'I/H 형강',
  'T-slot (20 class)': 'T-슬롯 (20 시리즈)',
  centroid: '도심 (중심)',
  origin: '원점',
  'bottom-left': '하단 왼쪽',
  bottom: '하단',
  'bottom-right': '하단 오른쪽',
  left: '왼쪽',
  center: '중앙',
  right: '오른쪽',
  'top-left': '상단 왼쪽',
  top: '상단',
  'top-right': '상단 오른쪽',
  Mitre: '연귀 이음 (마이터)',
  'Mitre (45°)': '마이터 (45° 연귀)',
  Butt: '맞대기 이음 (버트)',
  Cope: '코프 절단 (곡면 맞춤)',
  'None (overlap)': '없음 (겹침)',
  'Ordered trim': '순서별 절단',
  'Hole saw': '홀쏘 노치',
  'V notch': 'V 노치',
  'As the frame': '프레임 기본값 따름',
  Straight: '직선',
  'Arc by center': '중심점 호',
  'Arc through point': '통과점 호',
  'Tangent bend': '접선 굽힘',
  'Sketch path': '스케치 경로',
  'Twin side ribs': '양측 이중 리브',
  'Center rib': '중앙 리브',
  'No gusset (L-plate)': '거셋 없음 (L-플레이트)',
  '1 per leg': '다리당 1개',
  '2 per leg': '다리당 2개',
  'Its end': '끝단',
  'Its start': '시작단',
  'Over the end': '끝단 덮개형',
  'In the bore (a plug)': '내경 삽입형 (플러그)',
  'Outer only': '외측만',
  'Include inner bore': '내부 보어 포함',
  'Along direction': '지정 방향 투영',
  'Closest point': '최근접 점 투영',
  'Up (normal)': '위쪽 (법선)',
  'Down (opposite)': '아래쪽 (반대)',
  Overlap: '겹침',
  Partial: '부분 겹침',
  'Trim at face boundary': '면 경계에서 자르기',
  'Require full face': '전체 면 포함 필수',
  // Datum planes, Surface Extent, SubD refinement (#1395)
  'XY (top datum)': 'XY (상단 기준면)',
  'XZ (front datum)': 'XZ (정면 기준면)',
  'YZ (right datum)': 'YZ (우측 기준면)',
  'One side': '한쪽 방향',
  'Two sides': '양쪽 방향',
  '1 step (default)': '1단계 (기본)',
  '1 step (standard)': '1단계 (표준)',
  '2 steps (finer)': '2단계 (정밀)',
  '2 steps (finer G1 caps)': '2단계 (정밀 G1 캡)',
  '2 steps (smooth)': '2단계 (부드럽게)',
  // Sheet Metal Hem & Profile choices (#1401, #1546, #1541)
  'Open (180° + gap)': '열림 (180° + 간격)',
  'Closed (flat 180°)': '닫힘 (평면 180°)',
  Teardrop: '물방울형',
  Rolled: '말림형',
  'Stamped (hollow back)': '스탬핑 (중공 후면)',
  'Solid (filled back)': '솔리드 (채움 후면)',
  'Flat back': '평면 후면',
  Rounded: '둥글게',
  Lance: '랜스',
  'Square to round': '사각 → 원형',
  'Round to round': '원형 → 원형',
  'Square to square': '사각 → 사각',
  'Bent (press-brake)': '절곡 (프레스 브레이크)',
  'Formed (smooth)': '성형 (부드러운 곡면)',
  'L bracket': 'L 브래킷',
  'U channel': 'U 채널',
  Z: 'Z 형상',
  Hat: '햇(Hat) 형상',
  'Keep %': '유지 비율 (%)',
  'Target triangles': '목표 삼각형 수',
  // Bed Split (#1416)
  'Dowel (a separate pin)': '다웰 (별도 핀)',
  'Plug (a pin on one piece)': '플러그 (일체형 돌기 핀)',
  'Fixed coordinate': '고정 좌표',
  // Direct Face Edit: Split Face & Defeature (#1417)
  'Parting / pull direction': '파팅 / 탈형 방향',
  'Projected curve': '투영 곡선',
  'X axis': 'X축',
  'Y axis': 'Y축',
  'Z axis': 'Z축',
  'All regions': '모든 영역',
  'No (simplify whole body)': '아니오 (전체 바디 단순화)',
  'Yes (protect picked faces)': '예 (선택한 면 보호)',
  // Plane along path choices (#1687)
  'Ratio (0–1)': '비율 (0–1)',
  'Ratio (0-1)': '비율 (0-1)',
  'Distance (mm)': '거리 (mm)',
  Start: '시작',
  End: '끝',
  'Along tangent (+T)': '접선 방향 (+T)',
  'Flipped (−T)': '반대 방향 (−T)',
  'Flipped (-T)': '반대 방향 (-T)',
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
  estimate: '추정값',
  centroid: '도심',
  'As the frame': '프레임 기본값 따름',
  'Whole number from 2 to 36': '2~36 사이의 정수',
  'regions only': '영역만',
});

/**
 * Longest-first ordered feature-tree label prefixes so compound labels such as
 * `Spur gear M2 Z20`, `Extrude surface 20`, and `Sheet plate T1.5` translate cleanly
 * while preserving numeric/code suffixes verbatim.
 */
export const TREE_FEATURE_PREFIX_KO: readonly (readonly [string, string])[] = Object.freeze([
  ['Fill cut pattern', '채우기 컷 패턴'],
  ['Path cut pattern', '경로 컷 패턴'],
  ['Delete face · Heal through hole', '면 삭제 · 관통 구멍 치유'],
  ['Delete face · Heal fillet', '면 삭제 · 필렛 치유'],
  ['Delete face', '면 삭제'],
  ['Heal through hole', '관통 구멍 치유'],
  ['Heal fillet', '필렛 치유'],
  ['Edit Project curve', '곡면 투영 편집'],
  ['Project curve', '곡면 투영'],
  ['Base feature', '기본 피처'],
  ['Offset plane', '오프셋 평면'],
  ['Tangent plane', '접평면'],
  ['Plane at angle', '각도 평면'],
  ['3-point plane', '3점 평면'],
  ['Plane along path', '경로 수직 평면'],
  ['Midplane', '중간 평면'],
  ['Text emboss', '텍스트 양각'],
  ['Text engrave', '텍스트 음각'],
  ['Text relief', '텍스트 양각/음각'],
  ['Cylindrical wrap', '원통 래핑'],
  ['Dish', '오목면'],
  ['Dome', '돔'],
  ['Extrude surface', '곡면 돌출'],
  ['Revolve surface', '곡면 회전'],
  ['Sweep surface', '곡면 스윕'],
  ['Loft surface', '곡면 로프트'],
  ['Offset surface', '곡면 오프셋'],
  ['Offset face', '면 오프셋'],
  ['Offset Face', '면 오프셋'],
  ['Ruled surface', '직선 곡면'],
  ['Patch surface', '패치 곡면'],
  ['Extend surface', '곡면 연장'],
  ['Thicken surface', '곡면 두께 주기'],
  ['Trim surface', '곡면 트림'],
  ['Sew surface', '곡면 봉합'],
  ['Unstitch surface', '곡면 분리'],
  ['Unstitch Surface', '곡면 분리'],
  ['Surface emboss', '곡면 엠보스'],
  ['Surface deboss', '곡면 디보스'],
  ['Surface patch', '곡면 패치'],
  ['Blend surface', '곡면 블렌드'],
  ['BLEND SURFACE', '곡면 블렌드'],
  ['Edit Trim surface', '곡면 트림 편집'],
  ['Edit Blend surface', '곡면 블렌드 편집'],
  ['Edit Surface patch', '곡면 패치 편집'],
  ['Edit Ruled surface', '직선 곡면 편집'],
  ['Edit Network surface', '네트워크 곡면 편집'],
  ['Edit Offset surface', '곡면 오프셋 편집'],
  ['Side A', '측면 A'],
  ['Side B', '측면 B'],
  ['Bulge A', '볼록도 A'],
  ['Bulge B', '볼록도 B'],
  ['Flip tangent A', '접선 반전 A'],
  ['Flip tangent B', '접선 반전 B'],
  ['Reverse pairing', '연결 방향 반전'],
  ['Pick mode', '선택 방식'],
  ['G0 Position', 'G0 위치 연속'],
  ['G1 Tangent', 'G1 접선 연속'],
  ['G2 Curvature', 'G2 곡률 연속'],
  ['C0 (position)', 'G0 위치 연속'],
  ['C0 position', 'G0 위치 연속'],
  ['G1 (tangent)', 'G1 접선 연속'],
  ['G1 tangent', 'G1 접선 연속'],
  ['0 mm (automatic)', '0 mm (자동)'],
  ['Pick the first edge chain (or select 2 edges to blend immediately).', '첫 번째 모서리 체인을 선택하세요 (또는 모서리 2개를 선택하면 즉시 블렌드됩니다).'],
  ['Network surface', '네트워크 곡면'],
  ['Sweep along coil', '코일 스윕'],
  ['Mounting boss', '마운팅 보스'],
  ['Sheet plate', '판금 플레이트'],
  ['SHEET PLATE', '판금 플레이트'],
  ['Sheet metal', '판금'],
  ['Convert to Sheet', '판금 변환'],
  ['CONVERT TO SHEET', '판금 변환'],
  ['Lofted Flange', '로프트 플랜지'],
  ['LOFTED FLANGE', '로프트 플랜지'],
  ['Bend gusset', '거셋'],
  ['BEND GUSSET', '거셋'],
  ['Extruded hole', '버링'],
  ['EXTRUDED HOLE', '버링'],
  ['Extruded collar', '버링'],
  ['Edge flange', '모서리 플랜지'],
  ['Corner relief', '코너 릴리프'],
  ['Convert mesh to B-Rep', '메시 → B-Rep 변환'],
  ['FLANGE', '플랜지'],
  ['BEAD', '비드'],
  ['LOUVER', '루버'],
  ['Jog', '조그'],
  ['JOG', '조그'],
  ['Hem', '헴'],
  ['HEM', '헴'],
  ['Spur gear', '스퍼 기어'],
  ['Helical gear', '헬리컬 기어'],
  ['Bevel gear', '베벨 기어'],
  ['Worm gear', '웜 기어'],
  ['Linear pattern', '선형 패턴'],
  ['Circular pattern', '원형 패턴'],
  ['Circular Pattern', '원형 패턴'],
  ['Curve pattern', '곡선 패턴'],
  ['Driven sketch', '구동 스케치'],
  ['Surface Extrude', '곡면 돌출'],
  ['Surface extrude', '곡면 돌출'],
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
  ['Box', '박스'],
  ['Extrude', '돌출'],
  ['Revolve', '회전'],
  ['Sweep', '스윕'],
  ['Loft', '로프트'],
  ['Fillet', '필렛'],
  ['Chamfer', '모따기'],
  ['Shell', '쉘'],
  ['Hole', '구멍'],
  ['Draft', '기울기'],
  ['Flange', '플랜지'],
  ['Gusset', '거셋'],
  ['Louver', '루버'],
  ['Sheet Base', '판금 베이스'],
  ['Dimple', '딤플'],
  ['Bead', '비드'],
  ['Hem', '헴'],
  ['Jog', '조그'],
  ['Bend', '굽힘'],
  ['Mirror', '대칭 복사'],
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
  ['Scale', '크기 조절'],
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
  ['coil', '코일'],
  ['Capsule', '캡슐'],
  ['Ellipsoid', '타원체'],
  ['Text', '텍스트'],
  ['Smooth Screw', '매끈한 나사'],
  ['Smooth turn', '스무스 전환'],
  ['Ruled turn', '룰드 전환'],
  ['Pattern', '패턴'],
  ['Circular', '원형'],
  ['mirror', '대칭 복사'],
  ['open-path-sweep', '스윕'],
  ['Skeleton', '3D 패스'],
  ['Pipe', '파이프'],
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
    const frameFieldKey: Readonly<Record<string, Parameters<typeof studioT>[1]>> = {
      'Curved face': 'plane.ref.curvedFace',
      'Define by': 'plane.ref.defineBy',
      'First plane / face': 'plane.ref.firstPlane',
      'Second plane / face': 'plane.ref.secondPlane',
      'From plane': 'plane.ref.fromPlane',
      'Edge / Axis': 'plane.ref.edgeAxis',
      Elevation: 'plane.ref.elevation',
      Bisector: 'plane.ref.bisector',
      'Point 1': 'plane.ref.point1',
      'Point 2': 'plane.ref.point2',
      'Point 3': 'plane.ref.point3',
      'Em size': 'plastic.textRelief.emSize',
      'Baseline X': 'plastic.textRelief.baselineX',
      'Baseline Y': 'plastic.textRelief.baselineY',
      'Curve tolerance': 'plastic.textRelief.curveTolerance',
      Tracking: 'plastic.textRelief.tracking',
      'U start (native)': 'hud.cylWrap.uStart',
      'U end (native)': 'hud.cylWrap.uEnd',
      'V start (native)': 'hud.cylWrap.vStart',
      'V end (native)': 'hud.cylWrap.vEnd',
      Operation: 'hud.cylWrap.operation',
      Region: 'hud.cylWrap.region',
      Limits: 'hud.cylWrap.limitsLabel',
      'Width X': 'hud.field.width',
      Thickness: 'sheet.node.thickness',
      expression: 'diagnostic.validation.expressionKeyword',
    };
    if (frameFieldKey[label]) return studioT(locale, frameFieldKey[label]!);
  const direct = ISSUE719_BATCH3_TABLES.field[locale][label];
  if (direct) return direct;
  const hudKey = HUD_FIELD_LABEL_I18N[label];
  if (hudKey) return studioT(locale, hudKey);
  if (locale === 'ko') {
    const frameFieldKo: Readonly<Record<string, string>> = {
      'Leg along first member': '첫 번째 부재 다리 길이',
      'Leg along second member': '두 번째 부재 다리 길이',
      'Corner clip': '모서리 절단',
      'Plane offset': '평면 오프셋',
      'Centre distance': '중심 거리',
      'Chain links': '체인 링크 수',
      'Belt layout': '벨트 구성',
      'Bed X': '베드 X',
      'Bed Y': '베드 Y',
      'Bed Z': '베드 Z',
      'Member end': '부재 끝단',
      'Fit': '맞춤',
    };
    if (frameFieldKo[label]) return frameFieldKo[label];
  }
  if (HUD_FACE_TABLES[locale]) {
    const pointAxisMatch = /^Point (\d+) ([XYZ])$/.exec(label);
    if (pointAxisMatch) {
      return studioT(locale, 'frame.field.pointAxis', { index: pointAxisMatch[1], axis: pointAxisMatch[2] });
    }
    const cornerAtMatch = /^Corner at point (\d+)$/.exec(label);
    if (cornerAtMatch) return `점 ${cornerAtMatch[1]} 코너 접합`;
    const gapAtMatch = /^Point (\d+) weld gap$/.exec(label);
    if (gapAtMatch) return `점 ${gapAtMatch[1]} 용접 간격`;
    const notchAtMatch = /^Point (\d+) notch$/.exec(label);
    if (notchAtMatch) return `점 ${notchAtMatch[1]} 노치`;
    const sectionSourceMatch = /^Section (\d+) source$/.exec(label);
    if (sectionSourceMatch) return studioT(locale, 'loft.field.sectionSource', { index: sectionSourceMatch[1] });
    const sectionHeightMatch = /^Section (\d+) · height$/.exec(label);
    if (sectionHeightMatch) return studioT(locale, 'loft.field.sectionHeight', { index: sectionHeightMatch[1] });
    const sectionFieldMatch = /^Section (\d+) · (.+)$/.exec(label);
    if (sectionFieldMatch) {
      const rest = sectionFieldMatch[2].trim();
      const translatedRest = ISSUE719_BATCH3_TABLES.field[locale][rest] ?? rest;
      return studioT(locale, 'loft.field.sectionField', { index: sectionFieldMatch[1], field: translatedRest });
    }
    const guideMidMatch = /^Guide (\d+) middle (?:section )?([XY])$/.exec(label);
    if (guideMidMatch) {
      return studioT(locale, 'loft.field.guideMiddle', { index: guideMidMatch[1], axis: guideMidMatch[2] });
    }
    const stepDiaMatch = /^Step (\d+)\s*Ø$/.exec(label);
    if (stepDiaMatch) {
      return studioT(locale, 'parts.field.stepDia', { step: stepDiaMatch[1] });
    }
    const stepLenMatch = /^Step (\d+)\s+length$/i.exec(label);
    if (stepLenMatch) {
      return studioT(locale, 'parts.field.stepLength', { step: stepLenMatch[1] });
    }
    const zeroSuffixMatch = /^(.+?)\s*\(0:\s*(?:none|없음)\)$/i.exec(label);
    if (zeroSuffixMatch) {
      const base = translateNodeFieldLabel(locale, zeroSuffixMatch[1].trim());
      return studioT(locale, 'parts.field.zeroNone', { base });
    }
  }
  return label;
}

const AXIS_CHOICE_FIELD_KEYS: ReadonlySet<string> = Object.freeze(new Set(['axis', 'rotateAxis', 'direction']));

/**
 * Shared Create (`Hud.tsx`) <-> Re-Edit (`NodeEditor.tsx`) choice label localizer (#1742).
 * Prevents sheet-metal profile choice `'Z' -> 'Z 형상'` from leaking into axis choices (`'Z' -> 'Z축'`).
 */
export function translateFieldChoiceLabel(locale: StudioLocale, fieldKey: string, label: string): string {
  const cleaned = label.replace(/\s*\(n\d+\)\s*$/i, '').trim();
  if (fieldKey === 'cornerSolution') {
    if (cleaned === 'Hollow') return studioT(locale, 'hud.choice.hollow');
    if (cleaned === 'Raised') return studioT(locale, 'hud.choice.raised');
  }
  if (AXIS_CHOICE_FIELD_KEYS.has(fieldKey) && (cleaned === 'X' || cleaned === 'Y' || cleaned === 'Z')) {
    return locale === 'en' ? cleaned : translateNodeChoiceLabel(locale, `${cleaned} axis`);
  }
  return translateNodeChoiceLabel(locale, label);
}

export function translateNodeChoiceLabel(locale: StudioLocale, label: string): string {
  // Never expose internal node IDs such as `(n2)` or `(n3)` in user-facing feature choice chips/selects (#1662).
  const cleaned = label.replace(/\s*\(n\d+\)\s*$/i, '').trim();
  if (cleaned === 'Non-uniform (X / Y / Z)') return studioT(locale, 'hud.choice.nonUniformXYZ');
  if (cleaned === 'Linear slots' || cleaned === 'Linear') return studioT(locale, 'hud.vent.pattern.linear');
  if (cleaned === 'Honeycomb') return studioT(locale, 'hud.vent.pattern.honeycomb');
  if (cleaned === 'Radial rings' || cleaned === 'Radial') return studioT(locale, 'hud.vent.pattern.radial');
  if (cleaned === 'Rectangle') return studioT(locale, 'hud.choice.rectangle');
  if (cleaned === 'Circle') return studioT(locale, 'hud.choice.circle');
  if (cleaned === 'Current region snapshot') return studioT(locale, 'hud.pattern.currentRegionSnapshot');
  if (cleaned === 'Longer side') return studioT(locale, 'fullRound.choice.longerSide');
  if (cleaned === 'Radial proportional') return studioT(locale, 'railRevolve.choice.radialProportional');
  if (cleaned === 'Solid body') return studioT(locale, 'railRevolve.choice.solidBody');
  if (cleaned === 'Sheet surface') return studioT(locale, 'railRevolve.choice.sheetSurface');
  if (cleaned === 'Tangent chain') return studioT(locale, 'bandSurface.choice.tangentChain');
  if (cleaned === 'Single edge') return studioT(locale, 'bandSurface.choice.singleEdge');
  if (cleaned === 'Keep') return studioT(locale, 'bandSurface.choice.keep');
  if (cleaned === 'Side A (click)') return studioT(locale, 'bandSurface.choice.sideA');
  if (cleaned === 'Side B (click)') return studioT(locale, 'bandSurface.choice.sideB');
  if (cleaned === 'Lip (raised)') return studioT(locale, 'hud.lipGroove.lipRaised');
  if (cleaned === 'Groove (recessed)') return studioT(locale, 'hud.lipGroove.grooveRecessed');
  if (cleaned === 'Lip') return studioT(locale, 'hud.lipGroove.lipShort');
  if (cleaned === 'Groove') return studioT(locale, 'hud.lipGroove.grooveShort');
  if (cleaned === 'Inner wall') return studioT(locale, 'hud.lipGroove.innerWall');
  if (cleaned === 'Outer wall') return studioT(locale, 'hud.lipGroove.outerWall');
  if (cleaned === 'Inner') return studioT(locale, 'hud.lipGroove.innerShort');
  if (cleaned === 'Outer') return studioT(locale, 'hud.lipGroove.outerShort');
  if (cleaned === 'Surface') return studioT(locale, 'cap.result.surface');
  if (cleaned === 'Solid (close volume)') return studioT(locale, 'cap.result.solid');
  if (cleaned === 'Preserve facets') return studioT(locale, 'mesh.convert.preserveFacets');
  if (cleaned === 'Triangulate planar') return studioT(locale, 'mesh.convert.triangulatePlanar');
  if (cleaned === 'Keep tools') return studioT(locale, 'boundaryFill.consume.no');
  if (cleaned === 'Consume tools') return studioT(locale, 'boundaryFill.consume.yes');
  if (cleaned === 'Yes (keep open sheet if unclosed)') return studioT(locale, 'hud.sew.allowOpenYes');
  if (cleaned === 'No (require closed solid)') return studioT(locale, 'hud.sew.allowOpenNo');
  if (cleaned === 'Custom / Picked X, Y, Z') return studioT(locale, 'hud.option.customPickedXyz');
  if (cleaned === 'Custom X, Y, Z') return studioT(locale, 'hud.option.customXyz');
  if (cleaned === 'Default') return studioT(locale, 'hud.option.default');
  if (cleaned === 'In a row') return studioT(locale, 'hud.choice.inARow');
  if (cleaned === 'On a circle') return studioT(locale, 'hud.choice.onACircle');
  if (cleaned === 'G1 (tangent)' || cleaned === 'G1 tangent') return studioT(locale, 'hud.choice.g1Tangent');
  if (cleaned === 'C0 (position)' || cleaned === 'C0 position') return studioT(locale, 'hud.choice.c0Position');
  if (cleaned === 'Reverse normal') return studioT(locale, 'surface.reverseNormal.label');
  if (cleaned === 'Edit Band surface') return studioT(locale, 'surface.band.editTitle');
  if (cleaned === 'Keep') return studioT(locale, 'surface.band.repickKeep');
  if (cleaned === 'Along the normal' || cleaned === 'Normal') return studioT(locale, 'hud.choice.alongNormal');
  if (cleaned === 'Against it' || cleaned === 'Reverse') return studioT(locale, 'hud.choice.againstNormal');
  if (cleaned === 'Both sides') return studioT(locale, 'hud.choice.bothSides');
  const direct = ISSUE719_BATCH3_TABLES.choice[locale][cleaned];
  if (direct) return direct;
  if (locale === 'ko') {
    const snapMatch = /^Sketch\s+(\d+)\s*\(snapshot\)$/i.exec(cleaned);
    if (snapMatch) return `스케치 ${snapMatch[1]} (스냅샷)`;
    const formatted = formatTreeFeatureLabel(cleaned, locale);
    if (formatted !== cleaned) return formatted;
  }
  return cleaned;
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

function formatCompactParamNum(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function resolveRawFeatureLabelFormulas(
  input: string,
  parameters?: Readonly<Record<string, number>>,
): string {
  let resolved = input.replace(
    /Ø\s*([A-Za-z_][A-Za-z0-9_]*)\s*\/\s*2\b/g,
    (_m, param: string) => {
      const val = parameters?.[param];
      return typeof val === 'number' && Number.isFinite(val)
        ? `Ø${formatCompactParamNum(val)}`
        : `Ø${param}`;
    },
  );
  if (parameters) {
    resolved = resolved
      .replace(/Ø\s*([A-Za-z_][A-Za-z0-9_]*)\b/g, (full, param: string) => {
        const val = parameters[param];
        return typeof val === 'number' && Number.isFinite(val)
          ? `Ø${formatCompactParamNum(val)}`
          : full;
      })
      .replace(
        /\b(Cylinder|Extrude|Hole|Chamfer|Fillet|Box)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\*\s*([\d.]+))?\b/g,
        (full, kw: string, param: string, factorRaw?: string) => {
          const val = parameters[param];
          if (typeof val !== 'number' || !Number.isFinite(val)) return full;
          const factor = factorRaw !== undefined ? Number(factorRaw) : 1;
          const evaluated = Number.isFinite(factor) ? val * factor : val;
          return `${kw} ${formatCompactParamNum(evaluated)}`;
        },
      );
  }
  return resolved;
}

export function formatTreeFeatureLabel(
  rawLabel: string,
  locale: StudioLocale,
  parameters?: Readonly<Record<string, number>>,
): string {
  const table = { en: null as readonly (readonly [string, string])[] | null, ko: TREE_FEATURE_PREFIX_KO }[locale];
  if (!rawLabel) return rawLabel;
  // Normalize raw parenthesized edge topology tokens like `(n1.bottom|n1.side0)` on Plane at angle (#1763)
  const cleaned = resolveRawFeatureLabelFormulas(rawLabel, parameters)
    .replace(/\s*\(n\d+(?:\.[A-Za-z0-9_.[\]#+-]+)(?:\|n\d+(?:\.[A-Za-z0-9_.[\]#+-]+))*\)\s*$/g, '')
    .replace(/\s*\(n\d+(?:\.[A-Za-z0-9_.[\]#+.|-]+)\)\s*$/g, '')
    .replace(/\bedge-end:\d+:([^:]+):(start|end)\b/gi, (_m, _edge: string, end: string) =>
      `(${studioT(locale, end.toLowerCase() === 'start' ? 'plane.ref.edgeStart' : 'plane.ref.edgeEnd')})`,
    )
    .replace(/\s*\b(suppressed)\b/i, '');
  if (!table) {
    return cleaned
      .replace(/\bopen-path-sweep\b/gi, 'Sweep')
      .replace(/^Skeleton(?=\s|$)/i, '3D Path');
  }
  let out = cleaned;
  const editPrefix = /^Edit\s+(.+)$/i.exec(out);
  if (editPrefix && editPrefix[1]) {
    return `${formatTreeFeatureLabel(editPrefix[1], locale, parameters)} 편집`;
  }
  const sketchDashShape = /^Sketch\s*[-–]\s*([a-zA-Z0-9 _-]+)$/i.exec(out);
  if (sketchDashShape && sketchDashShape[1]) {
    const rawKind = sketchDashShape[1].trim().toLowerCase();
    const shapeKey =
      rawKind === 'rectangle' ? 'sketch.shape.rectangle'
        : rawKind === 'circle' ? 'sketch.shape.circle'
          : rawKind === 'slot' ? 'sketch.shape.slot'
            : rawKind === 'polygon' ? 'sketch.shape.polygon'
              : rawKind === 'ellipse' ? 'ribbon.sketchToolLabel.ellipse'
                : rawKind === 'outline' ? 'sketch.shape.outline'
                  : rawKind === 'text' ? 'sketch.tool.text'
                    : rawKind === 'spline' ? 'ribbon.sketchToolLabel.spline'
                      : rawKind === 'bezier' || rawKind === 'bézier' ? 'ribbon.sketchToolLabel.bezier'
                        : null;
    if (shapeKey) {
      return `${studioT(locale, 'cmd.sketch')} · ${studioT(locale, shapeKey)}`;
    }
  }
  const textReliefDot = /^Text\s+(emboss|engrave)\s*·\s*(.+)$/i.exec(out);
  if (textReliefDot) {
    const modeLabel = studioT(locale, textReliefDot[1]!.toLowerCase() === 'emboss' ? 'plastic.textRelief.emboss' : 'plastic.textRelief.deboss');
    return `${studioT(locale, 'plastic.textRelief.title')} (${modeLabel}) · ${textReliefDot[2]!}`;
  }
  const textDot = /^Text\s*·\s*(.+)$/i.exec(out);
  if (textDot) {
    return `${studioT(locale, 'plastic.textRelief.text')} · ${textDot[1]!}`;
  }
  const pipeDia = /^Pipe\s+(Ø.+)$/i.exec(out);
  if (pipeDia) {
    return `파이프 ${pipeDia[1]!}`;
  }
  const endCapLabelMatch = /^End cap\s+(over|in)\s+member\s+(\d+)(?:['’]s)?\s+(start|end),\s*([\d.]+)\s+thick\b/i.exec(cleaned);
  if (endCapLabelMatch) {
    const endWord = studioT(locale, endCapLabelMatch[3]!.toLowerCase() === 'start' ? 'frame.note.endStart' : 'frame.note.endEnd');
    return studioT(
      locale,
      endCapLabelMatch[1]!.toLowerCase() === 'over' ? 'frame.label.endCapOver' : 'frame.label.endCapIn',
      { member: endCapLabelMatch[2]!, end: endWord, thickness: endCapLabelMatch[4]! },
    );
  }
  for (const [enPrefix, koPrefix] of table) {
    if (cleaned === enPrefix) {
      out = koPrefix;
      break;
    }
    if (cleaned.startsWith(`${enPrefix} `) || cleaned.startsWith(`${enPrefix}(`) || cleaned.startsWith(`${enPrefix}:`)) {
      out = `${koPrefix}${cleaned.slice(enPrefix.length)}`;
      break;
    }
  }
  return out
    .replace(/\bopen-path-sweep\b/gi, '스윕')
    .replace(/\bSkeleton\b/g, '3D 패스')
    .replace(/^Mesh\s+lattice\b/i, '격자 채우기 (메시)')
    .replace(/^Mesh\s+/i, '메시 ')
    .replace(/\bExtrude surface\b/gi, '곡면 돌출')
    .replace(/\bSurface Extrude\b/gi, '곡면 돌출')
    .replace(/\bBoundary fill solid\b/gi, '경계 채우기 솔리드')
    .replace(/^경계 채우기\s+solid\b/i, '경계 채우기 솔리드')
    .replace(/\bReverse normal\b/gi, '법선 반전')
    .replace(/^(?:Sew|봉합)\s+(\d+)\s+surfaces?\b/i, '곡면 $1개 봉합')
    .replace(/^(?:Unstitch|분리)\s+(\d+)\s+faces?\b/i, '면 $1개 분리')
    .replace(/^(?:Unstitch|분리)\s+surface\b/i, '곡면 분리')
    .replace(/^Frame\s+(.+?)\s*·\s*slope\s+([\d.+-]+)\s*·\s*(\d+)\s+members?\b/i, '프레임 $1 · 기울기 $2 · $3개 부재')
    .replace(/^Frame\s+(.+?)\s*·\s*(\d+)\s+members?\b/i, '프레임 $1 · $2개 부재')
    .replace(/^Frame\s+/i, '프레임 ')
    .replace(/^Member\s+/i, '부재 ')
    .replace(/\bSheet plate\b/gi, '판금 플레이트')
    .replace(/\bExtrude\s+([\d.]+)\b/gi, '돌출 $1')
    .replace(/\bDIN\s*580\s+Eye\s+Bolt\b/gi, 'DIN 580 아이 볼트')
    .replace(/\bEye\s+Bolt\b/gi, '아이 볼트')
    .replace(/\bSpur\s+Gear\b/gi, '스퍼 기어')
    .replace(/\bHelical\s+Gear\b/gi, '헬리컬 기어')
    .replace(/\bBody\s+(\d+)\b/g, '바디 $1')
    .replace(/\bRHS\b/g, '사각강관')
    .replace(/\bSHS\b/g, '정사각강관')
    .replace(/\bCHS\b/g, '원형강관')
    .replace(/\bTube\s+(Ø[\d.×]+)\b/g, '원형강관 $1')
    .replace(/\bConvert Mesh To Cad\b/gi, '메시 B-Rep 변환')
    .replace(/^Base plate\s+(.+?)\s*\(([^)]+)\)$/i, (_m, dims: string, bolts: string) => {
      const boltsKo = bolts
        .replace(/^4-bolt$/i, '4볼트')
        .replace(/^2-bolt$/i, '2볼트')
        .replace(/^blank$/i, '무공');
      return `베이스 플레이트 ${dims} (${boltsKo})`;
    })
    .replace(/^Base plate\s+/i, '베이스 플레이트 ')
    .replace(/^End cap in member\s+(\d+)(?:['’]s)?\s+(start|end),\s*([\d.]+)\s+thick\b/i, (_m, n: string, end: string, th: string) =>
      studioT(locale, 'frame.label.endCapIn', {
        member: n,
        end: studioT(locale, end.toLowerCase() === 'start' ? 'frame.note.endStart' : 'frame.note.endEnd'),
        thickness: th,
      }),
    )
    .replace(/^End cap over member\s+(\d+)(?:['’]s)?\s+(start|end),\s*([\d.]+)\s+thick\b/i, (_m, n: string, end: string, th: string) =>
      studioT(locale, 'frame.label.endCapOver', {
        member: n,
        end: studioT(locale, end.toLowerCase() === 'start' ? 'frame.note.endStart' : 'frame.note.endEnd'),
        thickness: th,
      }),
    )
    .replace(/^(?:Gusset|거셋)\s+(.+?)\s+at point\s+(\d+)\s+of\s+(n\d+)\b/i, '거셋 $1 (지점 $2 · $3)')
    .replace(/^Weld bead\s+([\d.]+)\s+on gusset\s+(n\d+)\b/i, '용접 비드 $1 mm (거셋 $2)')
    .replace(/^Weld bead\s+([\d.]+)\s+on\s+(.+)$/i, '용접 비드 $1 mm ($2)')
    .replace(/\b(\d+)\s+members?\b/gi, '$1개 부재')
    .replace(/·\s*slope\s+([\d.+-]+)/gi, '· 기울기 $1')
    .replace(/^Panel cutout\s*\(([^)]+)\)/i, (_m, style) => {
      const s = String(style).trim();
      const sKo = /^double-d$/i.test(s) ? '더블-D' : /^d-flat$/i.test(s) ? 'D-플랫' : /^keyed$/i.test(s) ? '키홈' : /^round$/i.test(s) ? '원형' : s;
      return `패널 컷아웃 (${sKo})`;
    })
    .replace(/^Panel cutout\b/i, '패널 컷아웃')
    .replace(/\bOffset [Ff]ace\b/g, '면 이동')
    .replace(/\bReplace [Ff]ace\b/g, '면 교체')
    .replace(/\bBox\s*·\s*negative\b/gi, '박스 · 음의 방향')
    .replace(/\bBox\s*·\s*positive\b/gi, '박스 · 양의 방향')
    .replace(/·\s*sym(?:metric)?\b/gi, '· 대칭')
    .replace(/\b(Fillet|Chamfer)\s+(\d+)\s*·\s*Face\b/gi, (_m, kind: string, n: string) =>
      `${/^fillet$/i.test(kind) ? '필렛' : '모따기'} ${n} · 면`,
    )
    .replace(/^Rest\s*\(([^)]+)\)/i, (_m, mode) => {
      const m = String(mode).trim();
      const mKo = /^raised$/i.test(m) ? '돌출' : /^pocket$/i.test(m) ? '포켓' : /^rimmed$/i.test(m) ? '테두리' : m;
      return `받침대 (${mKo})`;
    })
    .replace(/^Rest\b/i, '받침대')
    .replace(/^Connector opening for\s+(.+)$/i, '커넥터 개구부 ($1)')
    .replace(/^Connector body in\s+(.+)$/i, '커넥터 본체 ($1)')
    .replace(/^Throated worm wheel\s+(.+)$/i, '스로티드 웜 휠 $1')
    .replace(/^Cylindrical worm wheel\s+(.+)$/i, '원통형 웜 휠 $1')
    .replace(/^Worm wheel\s+(.+)$/i, '웜 휠 $1')
    .replace(/^Worm\s+(ZI|ZA)\s+(.+)$/i, '웜 기어 $1 $2')
    .replace(/^Sprocket\s+(z\d+)\s+for\s+([^,]+),\s*tip\s*(Ø[\d.]+)$/i, '스프로킷 $1 ($2, 이끝 $3)')
    .replace(/^Sprocket\s+(.+)$/i, '스프로킷 $1')
    .replace(/^Bearing\s+(.+?)\s+on step\s+(\d+)$/i, '베어링 $1 ($2단)')
    .replace(/^Shaft\s+(\d+)\s+steps\s+(.+),\s*keyed$/i, '축 $1단 $2 (키홈)')
    .replace(/^Shaft\s+(\d+)\s+steps\s+(.+)$/i, '축 $1단 $2')
    .replace(/^Shaft\s+([\d.]+)\s*mm:\s*(.+)$/i, '축 $1 mm: $2')
    .replace(/^Hex head bolt\s+(.+)$/i, '육각 머리 볼트 $1')
    .replace(/^Bolt\s+(.+)$/i, '볼트 $1')
    .replace(/^([a-z0-9_-]+)\s+on features\s+(\d+)\s+and\s+(\d+)$/i, '$1 벨트·체인 (피처 $2 · $3)')
    .replace(/^CONVERT TO SHEET\b/i, '판금 변환')
    .replace(/^Convert to Sheet\b/i, '판금 변환')
    .replace(/^LOFTED FLANGE\b/i, '로프트 플랜지')
    .replace(/^BEND GUSSET\b/i, '거셋')
    .replace(/^EXTRUDED HOLE\b/i, '버링')
    .replace(/^Extruded\s+(?:hole|collar)\b/i, '버링')
    .replace(/^Extruded\s+(?=Ø)/i, '버링 ')
    .replace(/^BEAD\b/i, '비드')
    .replace(/^FLANGE\b/i, '플랜지')
    .replace(/^(?:Corner relief|코너 릴리프)\s+round\b/i, '코너 릴리프 원형')
    .replace(/^(?:Corner relief|코너 릴리프)\s+square\b/i, '코너 릴리프 사각형')
    .replace(/^(?:Corner relief|코너 릴리프)\s+tear\b/i, '코너 릴리프 찢김')
    .replace(/^HEM\s*·\s*OPEN\b/i, '헴 · 열림')
    .replace(/^HEM\s*·\s*CLOSED\b/i, '헴 · 닫힘')
    .replace(/^HEM\s*·\s*TEARDROP\b/i, '헴 · 눈물방울')
    .replace(/^HEM\b/i, '헴')
    .replace(/^헴\s*·\s*open\b/i, '헴 · 열림')
    .replace(/^헴\s*·\s*closed\b/i, '헴 · 닫힘')
    .replace(/^헴\s*·\s*teardrop\b/i, '헴 · 눈물방울')
    .replace(/·\s*Bent\b/g, '· 절곡')
    .replace(/·\s*Formed\b/g, '· 성형')
    .replace(/^JOG\b/i, '조그')
    .replace(/^LOUVER\b/i, '루버')
    .replace(/^FRUSTUM\s+/i, '원뿔대 ')
    .replace(/^TORUS\s+/i, '원환체 ')
    .replace(/^DOME\s+/i, '돔 ')
    .replace(/^Cut pattern\s+(\d+)\s*×\s*(\d+)\b/i, '절삭 패턴 $1 × $2')
    .replace(/^Cut pattern\s*×\s*(\d+)\b/i, '절삭 패턴 ×$1')
    .replace(/^SUBD BOX\s*\((\d+)\s+QUADS\)/i, 'SubD 박스 ($1 쿼드)')
    .replace(/^SUBD BOX\s*\((\d+)\s+FACES\)/i, 'SubD 박스 ($1 면)')
    .replace(/^SUBD BOX\b/i, 'SubD 박스')
    .replace(/^SUBD SPHERE\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 구 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^SUBD CYLINDER\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 원통 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^(?:Vent|통풍구)\s*\((linear|honeycomb|radial)\)\s*([\d.]+)\s*mm$/i, (_m, p, sw) => {
      const pKo = /^linear$/i.test(p) ? '선형' : /^honeycomb$/i.test(p) ? '벌집형' : '방사형';
      return `통풍구 (${pKo}) ${sw} mm`;
    })
    .replace(/^(?:Lip|립)\s+([\d.]+)\s*×\s*([\d.]+)\s*\((inner|outer)\)$/i, (_m, h, t, s) => `립 ${h} × ${t} (${/^inner$/i.test(s) ? '안쪽' : '바깥쪽'})`)
    .replace(/^(?:Groove|그루브|홈)\s+([\d.]+)\s*×\s*([\d.]+)\s*\((inner|outer)\)$/i, (_m, h, t, s) => `그루브 ${h} × ${t} (${/^inner$/i.test(s) ? '안쪽' : '바깥쪽'})`)
    .replace(/^Hole\s+(\d+)$/i, '구멍 $1')
    .replace(/^Hole\s+Ø([\d.]+)/i, '구멍 Ø$1')
    .replace(/^SKETCH\s*·\s*POLYGON$/i, '스케치 · 다각형')
    .replace(/^SUBD CONE\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 원뿔 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^SUBD TORUS\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 원환체 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^SUBD TUBE\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 튜브 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^SUBD PLANE\s*\((\d+)\s+(QUADS|FACES)\)/i, (_m, n, u) => `SubD 평면 (${n} ${/^quads$/i.test(u) ? '쿼드' : '면'})`)
    .replace(/^Snap-fit\b/i, '스냅핏')
    .replace(/\b(\d+)\s+ribs\b/gi, '리브 $1개')
    .replace(/\s*·\s*Top\s+Shell\s+\d+\s*·\s*Floor face\b/gi, ' · 윗면 · 바닥면')
    .replace(/\s*·\s*Bottom\s+Shell\s+\d+\s*·\s*Floor face\b/gi, ' · 아랫면 · 바닥면')
    .replace(/\bTop\s+n\d+\.floor\b/gi, '윗면 · 바닥면')
    .replace(/\bBottom\s+n\d+\.floor\b/gi, '아랫면 · 바닥면')
    .replace(/\bn\d+\.floor\b/gi, '바닥면')
    .replace(/\bTop\s+n\d+\.[A-Za-z0-9_.|@#-]+/gi, '윗면')
    .replace(/\bBottom\s+n\d+\.[A-Za-z0-9_.|@#-]+/gi, '아랫면')
    .replace(/\bn\d+\.[A-Za-z0-9_.|@#-]+\b/g, '')
    .replace(/·\s*Floor face\b/gi, '· 바닥면')
    .replace(/·\s*Top face\b/gi, '· 윗면')
    .replace(/·\s*Bottom face\b/gi, '· 아랫면')
    .replace(/·\s*Front face\b/gi, '· 앞면')
    .replace(/·\s*Back face\b/gi, '· 뒷면')
    .replace(/·\s*Left face\b/gi, '· 왼쪽 면')
    .replace(/·\s*Right face\b/gi, '· 오른쪽 면')
    .replace(/·\s*Side\s+(\d+)\b/gi, '· 측면 $1')
    .replace(/^Side\s+(\d+)\b/gi, '측면 $1')
    .replace(/^Top face\b/gi, '윗면')
    .replace(/^Bottom face\b/gi, '아랫면')
    .replace(/^Front face\b/gi, '앞면')
    .replace(/^Back face\b/gi, '뒷면')
    .replace(/^Left face\b/gi, '왼쪽 면')
    .replace(/^Right face\b/gi, '오른쪽 면')
    .replace(/\bsolid\s+(\d+)\b/gi, '솔리드 $1')
    .replace(/((?:구멍|카운터싱크|카운터보어|Hole)\s+Ø[\d.]+)\s+\(n\d+\)/g, '$1')
    .replace(/원형 패턴\s+Pattern\s+(\d+)\b/gi, '원형 패턴 $1')
    .replace(/\bCircular Pattern\s+(\d+)\b/gi, '원형 패턴 $1')
    .replace(/\bChamfer\s+(\d+)\b/gi, '모따기 $1')
    .replace(/\bHole\s+(\d+)\b/gi, '구멍 $1')
    .replace(/^Countersunk\b/i, '카운터싱크')
    .replace(/^Counterbored\b/i, '카운터보어')
    .replace(/^Hole\b/i, '구멍')
    .replace(/\bOffset surface\b/gi, '곡면 오프셋')
    .replace(/\bOffset face\b/gi, '면 오프셋')
    .replace(/\bDome\s+(\d+)\b/gi, '돔 $1')
    .replace(/^Box\b/i, '박스')
    .replace(/\bCopy surface\s*\(\s*(\d+)\s+faces?\s*\)/gi, '곡면 복사 (면 $1개)')
    .replace(/\bCopy surface\b/gi, '곡면 복사')
    .replace(/\bSheet Base\b/gi, '판금 베이스')
    .replace(/^Simplify mesh to (\d+(?:\.\d+)?)%$/i, '메시 단순화 ($1%)')
    .replace(/^Simplify mesh to ([\d,]+) triangles$/i, '메시 단순화 ($1개 삼각형)')
    .replace(/^Convert mesh to B-Rep$/i, '메시 → B-Rep 변환')
    .replace(/^CURVE PATTERN\b/i, '곡선 패턴')
    .replace(/^CYLINDRICAL WRAP\b/i, '원통 래핑')
    .replace(/^EMBOSS(?=\s*·|\s|$)/i, '양각')
    .replace(/^ENGRAVE(?=\s*·|\s|$)/i, '음각')
    .replace(/^DIAMOND(?=\s*·)/i, '다이아몬드')
    .replace(/^STRAIGHT(?=\s*·)/i, '직선')
    .replace(/^DIAGONAL[- ]RIGHT(?=\s*·)/i, '우사선')
    .replace(/^DIAGONAL[- ]LEFT(?=\s*·)/i, '좌사선')
    .replace(/\bTHRU\b/g, '관통')
    .replace(/^(?:SKETCH|스케치)\s*·\s*RECTANGLE\b/i, '스케치 · 사각형')
    .replace(/^(?:SKETCH|스케치)\s*·\s*CIRCLE\b/i, '스케치 · 원')
    .replace(/^(?:SKETCH|스케치)\s*·\s*POLYGON\b/i, '스케치 · 다각형')
    .replace(/^(?:SKETCH|스케치)\s*·\s*OUTLINE\b/i, '스케치 · 외곽선')
    .replace(/^(?:SKETCH|스케치)\s*·\s*SLOT\b/i, '스케치 · 슬롯')
    .replace(/^(?:SKETCH|스케치)\s*·\s*ELLIPSE\b/i, '스케치 · 타원')
    .replace(/^(?:SKETCH|스케치)\s*·\s*SPLINE\b/i, '스케치 · 스플라인')
    .replace(/^(?:SKETCH|스케치)\s*·\s*EQUATION CURVE\b/i, '스케치 · 방정식 곡선')
    .replace(/^(?:SKETCH|스케치)\s*·\s*LOOP\b/i, '스케치 · 폐곡선')
    .replace(/\bSurface Extrude\b/gi, '곡면 돌출')
    .replace(/\bExtrude\s+([\d.]+)\b/gi, '돌출 $1')
    .replace(/\bDIN\s*580\s+Eye\s+Bolt\b/gi, 'DIN 580 아이 볼트')
    .replace(/\bEye\s+Bolt\b/gi, '아이 볼트')
    .replace(/\bSpur\s+Gear\b/gi, '스퍼 기어')
    .replace(/\bHelical\s+Gear\b/gi, '헬리컬 기어')
    .replace(/\bBlend surface\s+(G[012])\b/gi, '곡면 블렌드 $1')
    .replace(/\bSurface patch\b/gi, '곡면 패치')
    .replace(/\bSkeleton\s*·\s*(\d+)\s+points?,\s*(\d+)\s+segments?\b/gi, '3D 패스 · 점 $1개, 선분 $2개')
    .replace(/\bSkeleton\s+(\d+)\b/gi, '3D 패스 $1')
    .replace(/^Skeleton\b/i, '3D 패스')
    .replace(/\bOffset plane\b/gi, '오프셋 평면')
    .replace(/\bby sketch\b/gi, '(스케치 기준)')
    .replace(/\bby surface\b/gi, '(곡면 기준)')
    .replace(/·\s*negative\b/gi, `· ${studioT(locale, 'hud.direction.negative')}`)
    .replace(/·\s*positive\b/gi, `· ${studioT(locale, 'hud.direction.positive')}`)
    .replace(/·\s*neg\b/gi, `· ${studioT(locale, 'hud.direction.negative')}`)
    .replace(/·\s*pos\b/gi, `· ${studioT(locale, 'hud.direction.positive')}`)
    .replace(/(통풍구|Vent)\s*\(\s*linear\s*\)/gi, (_m, p) => `${p} (${studioT(locale, 'hud.vent.pattern.linear')})`)
    .replace(/(통풍구|Vent)\s*\(\s*honeycomb\s*\)/gi, (_m, p) => `${p} (${studioT(locale, 'hud.vent.pattern.honeycomb')})`)
    .replace(/(통풍구|Vent)\s*\(\s*radial\s*\)/gi, (_m, p) => `${p} (${studioT(locale, 'hud.vent.pattern.radial')})`)
    .replace(/^(Lip|Groove)\s+([\d.]+)\s*×\s*([\d.]+)\s*\((inner|outer)\)$/i, (_m, mode: string, h: string, t: string, side: string) =>
      `${studioT(locale, mode.toLowerCase() === 'groove' ? 'hud.lipGroove.grooveShort' : 'hud.lipGroove.lipShort')} ${h} × ${t} (${studioT(locale, side.toLowerCase() === 'outer' ? 'hud.lipGroove.outerShort' : 'hud.lipGroove.innerShort')})`)
    .replace(/\bSurface Loft\s+(\d+)\b/gi, `${studioT(locale, 'body.name.loft')} $1`)
    .replace(/\bSurface Patch\s+(\d+)\b/gi, `${studioT(locale, 'cmd.surfacePatch')} $1`)
    .replace(/\bSew\s+(\d+)\b/gi, `${studioT(locale, 'body.name.sew')} $1`)
    .replace(/\bCustom Sweep\b/gi, studioT(locale, 'body.name.customSweep'))
    .replace(/\bSketch\s+(\d+)\s*\((Circle|Rectangle|Slot|Polygon)\)/gi, (_m, n: string, kind: string) => {
      const k = kind.toLowerCase();
      const shapeKo = k === 'circle' ? '원' : k === 'rectangle' ? '직사각형' : k === 'slot' ? '슬롯' : '다각형';
      return `스케치 ${n} (${shapeKo})`;
    })
    .replace(/^Sketch\s*·\s*/i, '스케치 · ')
    .replace(/^SKETCH\b/, '스케치')
    .replace(/^LOFT\b/, '로프트')
    .replace(/\bRuled\b/g, '직선 보간')
    .replace(/\bSmooth\b/g, '부드럽게')
    .replace(/\b(\d+)\s+sections\b/gi, '$1단면')
    .replace(/\bLoft\s+(\d+)\b/g, '로프트 $1')
    .replace(/·\s*Face\b/g, '· 면')
    .replace(/·\s*outline\b/gi, '· 외곽선')
    .replace(/\(height order\)/gi, '(높이 순)')
    .replace(/\(station order\)/gi, '(단면 순)')
    .replace(/\(picked order\)/gi, '(선택 순)')
    .replace(/\((\d+)\s+edges?\)/gi, '(모서리 $1개)')
    .replace(/\b(\d+)\s+edges?\b/gi, '모서리 $1개')
    .replace(/\b(\d+)\s+corners?\b/gi, '코너 $1개')
    .replace(/·\s*rectangle\b/gi, '· 직사각형')
    .replace(/·\s*circle\b/gi, '· 원')
    .replace(/·\s*slot\b/gi, '· 슬롯')
    .replace(/·\s*polygon\b/gi, '· 다각형')
    .replace(/·\s*ellipse\b/gi, '· 타원')
    .replace(/·\s*line\b/gi, '· 선')
    .replace(/·\s*arc\b/gi, '· 호')
    .replace(/·\s*Far seat\b/gi, '· 반대쪽 자리');
}

export const HUD_FACE_LABEL_KO: Readonly<Record<string, string>> = Object.freeze({
  Top: '윗면',
  Bottom: '아랫면',
  'Top face': '윗면',
  'Bottom face': '아랫면',
  'Top · +Z': '윗면 · +Z',
  'Bottom · −Z': '아랫면 · −Z',
  'Reflected body only': '대칭 바디만 유지',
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
  'Bend face': '굽힘면',
  'pick one cylindrical bend face of a sheet body': '판금 바디의 원통형 굽힘면 1개를 선택하세요',
  'Pick one cylindrical bend face of a sheet-metal body.': '판금 바디의 원통형 굽힘면 1개를 선택하세요.',
  'pick a planar face of a sheet body': '판금 바디의 평면 1개를 선택하세요',
  'Mounting boss': '마운팅 보스',
});

const HUD_FACE_TABLES: Readonly<Record<StudioLocale, Readonly<Record<string, string>> | null>> = Object.freeze({
  en: null,
  ko: HUD_FACE_LABEL_KO,
});

const UNIT_ONLY_PAREN_RE = /^(?:mm|cm|m|in|deg|°|%|N|N·mm|g|kg|Hz|s|ms)$/i;

export function translateHudFieldLabel(locale: StudioLocale, rawLabel: string): string {
  if (rawLabel === 'Start point') return studioT(locale, 'hud.field.startPoint');
  if (rawLabel === 'End point') return studioT(locale, 'hud.field.endPoint');
  if (rawLabel === 'P1 X, Y, Z') return studioT(locale, 'hud.field.p1Coords');
  if (rawLabel === 'P2 X, Y, Z') return studioT(locale, 'hud.field.p2Coords');
  if (rawLabel === 'Point') return studioT(locale, 'hud.field.point');
  if (rawLabel === 'Name') return studioT(locale, 'hud.field.name');
  if (!HUD_FACE_TABLES[locale]) return rawLabel;
  const direct = ISSUE719_BATCH3_TABLES.field[locale][rawLabel];
  if (direct) return direct;
  const dynamicNode = translateNodeFieldLabel(locale, rawLabel);
  if (dynamicNode !== rawLabel) return dynamicNode;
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
  const trimmedText = text.trim().replace(/(^|[\s(,\[])-(0(?:\.0+)?)(?=$|[\s,)\]])/g, '$1$2');
  if (/^Fitted open path$/i.test(trimmedText)) {
    return studioT(locale, 'hud.sweep.fittedOpenPath');
  }
  if (/^Select an open sheet surface body to flip its normal orientation\.?$/i.test(trimmedText)) {
    return studioT(locale, 'surface.reverseNormal.selectGuide');
  }
  if (/^1\s+face\s+selected$/i.test(trimmedText)) {
    return studioT(locale, 'offsetSurface.faceSelectedFallback');
  }
  const facesSelectedMatch = /^(\d+)\s+faces\s+selected$/i.exec(trimmedText);
  if (facesSelectedMatch) {
    return studioT(locale, 'offsetSurface.facesSelectedCount', { count: facesSelectedMatch[1] });
  }
  if (/^Pick one or more faces\.?$/i.test(trimmedText)) {
    return studioT(locale, 'offsetSurface.pickFacesHint');
  }
  const cbDescMatch = /^Counterbore\s+Ø([\d.]+)\s*[×x]\s*([\d.]+)\s+deep\s+on\s+a\s+Ø([\d.]+)\s+hole$/i.exec(trimmedText);
  if (cbDescMatch) {
    return studioT(locale, 'hud.hole.counterboreDesc', {
      cbDia: cbDescMatch[1],
      cbDepth: cbDescMatch[2],
      holeDia: cbDescMatch[3],
    });
  }
  const csDescMatch = /^Countersink\s+Ø([\d.]+)\s*[×x]\s*([\d.]+°)\s+on\s+a\s+Ø([\d.]+)\s+hole$/i.exec(trimmedText);
  if (csDescMatch) {
    return studioT(locale, 'hud.hole.countersinkDesc', {
      csDia: csDescMatch[1],
      csAngle: csDescMatch[2],
      holeDia: csDescMatch[3],
    });
  }
  if (/^Select one horizontal planar face \(top, bottom, or shell floor\) on a solid body\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.rib.selectFaceGuide');
  }
  if (/^Counterbore diameter must be (?:greater|larger) than the (?:through-)?hole diameter\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.hole.validation.counterboreWider');
  }
  if (/^The K-factor lies from 0(?: \(the inner face\))? to 1(?: \(the outer face\))?;\s*0\.3[–-]0\.5 is usual\.?$/i.test(trimmedText)) {
    return studioT(locale, 'sheet.validation.kFactorRange');
  }
  if (/^Give the sheet a thickness and a bend radius above 0\.?$/i.test(trimmedText)) {
    return studioT(locale, 'sheet.validation.thicknessAndRadiusPositive');
  }
  if (/^Give the sheet a bend radius above 0\.?$/i.test(trimmedText)) {
    return studioT(locale, 'sheet.validation.bendRadiusPositive');
  }
  const sheetThicknessExceedsMatch = /^sheet thickness\s+([\d.]+)\s*mm\s+exceeds\b/i.exec(trimmedText);
  if (sheetThicknessExceedsMatch) {
    return studioT(locale, 'sheet.validation.thicknessExceedsLimit', { thickness: sheetThicknessExceedsMatch[1]! });
  }
  if (/^Select one solid body to hollow for printing\.?$/i.test(trimmedText)) {
    return studioT(locale, 'prereq.reason.hollowSolidBody');
  }
  if (/^Weld gap must be between 0 and 50 mm\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameMiter.weldGapRange');
  }
  if (/^Select two meeting frame members to apply a miter or butt corner trim\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameMiter.selectTwoMembers');
  }
  if (/^Those two members do not meet\b/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameGusset.notMeeting');
  }
  if (/^Place gusset on flat inner faces\b/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameGusset.innerFaceHint');
  }
  if (/^That joint takes no fillet bead\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameWeld.noFilletBead');
  }
  if (/^Use fillet on square-end\/gusset joints, groove on mitres, and corner on flush caps\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.frameWeld.beadTypeHint');
  }
  if (/^The bead['’]s seam is not flat\.?$/i.test(trimmedText)) {
    return studioT(locale, 'mesh.error.beadSeamNotPlanar');
  }
  if (/^A coped or envelope-trimmed end meets its member along a curve:\s*a fillet bead there is not modelled\.?$/i.test(trimmedText)) {
    return studioT(locale, 'mesh.error.beadCopedCurveHint');
  }
  if (/^Text relief:\s*size and depth must resolve to positive native lengths\.?$/i.test(trimmedText)) {
    return studioT(locale, 'plastic.textRelief.refusal.invalidInput');
  }
  if (/^No glyph for Unicode scalar\b/i.test(trimmedText)) {
    return studioT(locale, 'plastic.textRelief.refusal.missingGlyph');
  }
  if (/^Shift-click 2 or more sketches\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.loft.shiftClickSketches');
  }
  const sketchesSelMatch = /^(\d+)\s+sketches?\s+selected\.?$/i.exec(trimmedText);
  if (sketchesSelMatch) {
    return studioT(locale, 'hud.loft.sketchesSelected', { count: sketchesSelMatch[1] });
  }
  const threadShaftMatch = /^a\s+(shaft|hole)\s+Ø([\d.]+)$/i.exec(trimmedText);
  if (threadShaftMatch) {
    return studioT(
      locale,
      threadShaftMatch[1].toLowerCase() === 'shaft' ? 'hud.thread.shaftFace' : 'hud.thread.holeFace',
      { dia: threadShaftMatch[2] },
    );
  }
  const knurlExtCylMatch = /^External\s+cylinder\s+Ø([\d.]+)\s*mm$/i.exec(trimmedText);
  if (knurlExtCylMatch) {
    return studioT(locale, 'hud.knurl.externalCylinder', { dia: knurlExtCylMatch[1] });
  }
  if (/^Original \+Y half, first native quarter$/i.test(trimmedText)) {
    return studioT(locale, 'hud.cylWrap.regionOriginal');
  }
  if (/^Selected cylindrical wall native UV span$/i.test(trimmedText)) {
    return studioT(locale, 'hud.cylWrap.regionNativeUv');
  }
  if (/^0\s*<\s*U start\s*<\s*U end\s*<\s*0\.5/i.test(trimmedText)) {
    return studioT(locale, 'hud.cylWrap.limits');
  }
  if (/^Pick one flat top face facing \+Z\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.textRelief.pickFace');
  }
  if (/^Pick one cylindrical wall face\.?$/i.test(trimmedText)) {
    return studioT(locale, 'hud.cylWrap.pickFace');
  }
  if (/^Three-point plane requires three distinct points\.?$/i.test(trimmedText)) {
    return studioT(locale, 'plane.ref.distinctError');
  }
  if (/^Default reference$/i.test(trimmedText)) {
    return studioT(locale, 'plane.ref.defaultRef');
  }
  if (/^Forward \(\+angle\)$/i.test(trimmedText)) {
    return studioT(locale, 'plane.ref.forwardAngle');
  }
  if (/^Reverse \([−-]angle\)$/i.test(trimmedText)) {
    return studioT(locale, 'plane.ref.reverseAngle');
  }
  if (/^Primary$/i.test(trimmedText)) return studioT(locale, 'plane.ref.primary');
  if (/^Alternate$/i.test(trimmedText)) return studioT(locale, 'plane.ref.alternate');
  const dishSuppressed = /^(Dish|Dome)\s+([\d.]+)\s+suppressed$/i.exec(trimmedText);
  if (dishSuppressed) {
    return `${formatTreeFeatureLabel(`${dishSuppressed[1]!} ${dishSuppressed[2]!}`, locale)} 억제됨`;
  }
  const edgeEndText = /^edge-end:\d+:(.+):(start|end)$/i.exec(trimmedText);
  if (edgeEndText) {
    return studioT(locale, edgeEndText[2]!.toLowerCase() === 'start' ? 'plane.ref.edgeStart' : 'plane.ref.edgeEnd');
  }
  const cbThrough = /^Ø([\d.]+)\s*×\s*([\d.]+)\s+deep\s+on\s+a\s+Ø([\d.]+)\s+through\s+hole$/i.exec(trimmedText);
  if (cbThrough) {
    return studioT(locale, 'hud.hole.counterboreSummaryThrough', { cd: cbThrough[1], ch: cbThrough[2], d: cbThrough[3] });
  }
  const cbBlind = /^Ø([\d.]+)\s*×\s*([\d.]+)\s+deep\s+on\s+a\s+Ø([\d.]+)\s*×\s*([\d.]+)\s+deep\s+hole$/i.exec(trimmedText);
  if (cbBlind) {
    return studioT(locale, 'hud.hole.counterboreSummaryBlind', { cd: cbBlind[1], ch: cbBlind[2], d: cbBlind[3], depth: cbBlind[4] });
  }
  const csThrough = /^Ø([\d.]+)\s*×\s*([\d.?]+)°\s+on\s+a\s+Ø([\d.]+)\s+hole$/i.exec(trimmedText);
  if (csThrough) {
    return studioT(locale, 'hud.hole.countersinkSummaryThrough', { csd: csThrough[1], csa: csThrough[2], d: csThrough[3] });
  }
  const csBlind = /^Ø([\d.]+)\s*×\s*([\d.?]+)°\s+on\s+a\s+Ø([\d.]+)\s*×\s*([\d.]+)\s+deep\s+hole$/i.exec(trimmedText);
  if (csBlind) {
    return studioT(locale, 'hud.hole.countersinkSummaryBlind', { csd: csBlind[1], csa: csBlind[2], d: csBlind[3], depth: csBlind[4] });
  }
  const bareEdges = /^(\d+)\s+edges?(?:\s+selected)?\.?$/i.exec(trimmedText);
  if (bareEdges) return Number(bareEdges[1]) === 1 ? studioT(locale, 'selCtx.edgeOne') : studioT(locale, 'selCtx.edgeMany', { count: bareEdges[1] });
  const bareFaces = /^(\d+)\s+faces?(?:\s+selected)?\.?$/i.exec(trimmedText);
  if (bareFaces) return Number(bareFaces[1]) === 1 ? studioT(locale, 'selCtx.faceOne') : studioT(locale, 'selCtx.faceMany', { count: bareFaces[1] });
  const bareBodies = /^(\d+)\s+bod(?:y|ies)(?:\s+selected)?\.?$/i.exec(trimmedText);
  if (bareBodies) return Number(bareBodies[1]) === 1 ? studioT(locale, 'selCtx.bodyOne') : studioT(locale, 'selCtx.bodyMany', { count: bareBodies[1] });
  const roundFace = /^(\d+)\s+edges?\s+round\s+the\s+picked\s+face\.?$/i.exec(trimmedText);
  if (roundFace) return studioT(locale, 'hud.stepText.edgesRoundPickedFace', { count: roundFace[1] });
  const roundBody = /^(\d+)\s+edges?\s+(?:round|on)\s+the\s+picked\s+body\.?$/i.exec(trimmedText);
  if (roundBody) return studioT(locale, 'hud.stepText.edgesOnPickedBody', { count: roundBody[1] });
  const faceTable = HUD_FACE_TABLES[locale];
  if (!faceTable || !text) return text;
  if (faceTable[text]) return faceTable[text];
  const translateSegment = (segment: string): string => {
    const trimmed = segment.replace(/\s*\(n\d+\)\s*$/i, '').trim();
    if (faceTable[trimmed]) return faceTable[trimmed];
    if (/^(?:negative|neg)$/i.test(trimmed)) return studioT(locale, 'hud.direction.negative');
    if (/^(?:positive|pos)$/i.test(trimmed)) return studioT(locale, 'hud.direction.positive');
    const worldAxisCustom = /^World\s+([XYZ])\s+—\s+or click any straight edge \/ cylinder to pick a custom axis$/i.exec(trimmed);
    if (worldAxisCustom) return studioT(locale, 'hud.stepText.worldAxisCustom', { axis: worldAxisCustom[1].toUpperCase() });
    const allRegionsMatch = /^all\s+(\d+)\s+regions$/i.exec(trimmed);
    if (allRegionsMatch) return studioT(locale, 'hud.stepText.allRegions', { count: allRegionsMatch[1] });
    const sketchAxisMatch = /^sketch\s+([XYZ])$/i.exec(trimmed);
    if (sketchAxisMatch) return studioT(locale, 'hud.stepText.sketchAxis', { axis: sketchAxisMatch[1].toUpperCase() });
    const sideMatch = /^Side(?:\s+face)?\s+(.+)$/.exec(trimmed);
    if (sideMatch) return `측면 ${sideMatch[1]}`;
    const formatted = formatTreeFeatureLabel(trimmed, locale);
    return formatted.includes('→') ? formatted.replace(/\bSketch\s+(\d+)\b/g, '스케치 $1') : formatted;
  };
  return text.includes(' · ') ? text.split(' · ').map(translateSegment).join(' · ') : translateSegment(text);
}

const NOTICE_TEXT_EXTRA_KO: Readonly<Record<string, string>> = Object.freeze({
  'Select edges, a face, or a single solid body to chamfer (Shift-click for more edges).':
    '모따기할 모서리, 면 또는 단일 솔리드 바디를 선택하세요 (Shift+클릭으로 추가 선택).',
  'Pick two or more solid flat faces or finished sketches (Shift-click).':
    '로프트할 두 개 이상의 평면 또는 완료된 스케치를 선택하세요 (Shift+클릭).',
  'Pick side faces of one body to draft (Shift-click for more).':
    '기울기를 적용할 단일 바디의 측면을 선택하세요 (Shift+클릭으로 추가 선택).',
  'Select one or more faces on a body to copy or offset as a surface.':
    '곡면으로 복사하거나 오프셋할 바디의 면을 하나 이상 선택하세요.',
  'Interference needs two or more bodies.':
    '간섭 검사를 실행하려면 두 개 이상의 바디가 필요합니다.',
  'Select the flat face where the hole goes in.':
    '구멍이 진입할 평면을 선택하세요.',
  'Create or select a shaft': '먼저 축을 생성하거나 선택하세요.',
  'Create or insert at least one 3D body first.':
    '먼저 3D 바디를 하나 이상 생성하거나 삽입하세요.',
  'Thread length exceeds the selected face':
    '나사산 길이가 선택한 면의 길이를 초과합니다',
  'Shorten Length to fit the cylindrical face, or use 0 for the whole face. Reset restores the accepted thread.':
    '원통 면에 맞도록 길이를 줄이거나 전체 면에 적용하려면 0을 입력하세요. 초기화를 누르면 이전 나사산으로 복원됩니다.',
  'Pick one frame member for the cap.':
    '엔드 캡을 적용할 프레임 부재를 하나 선택하세요.',
  'Pick one frame member or gusset to weld.':
    '용접 비드를 적용할 프레임 부재나 거셋을 하나 선택하세요.',
  'Pick one finished sketch (or one curve) to project onto faces.':
    '면에 투영할 완료된 스케치 또는 곡선을 하나 선택하세요.',
  'Create a structural frame or frame member first to inspect its cut list.':
    '절단 목록을 확인하려면 먼저 구조 프레임 또는 프레임 부재를 생성하세요.',
  // Sheet Metal & Mesh Labs tooltips and refusals (#1401)
  'Pick one straight edge on the skin of a sheet-metal body.':
    '판금 바디 표면의 직선 모서리 1개를 선택하세요.',
  'Give the hem a length above 0 mm.':
    '헴 길이는 0 mm보다 커야 합니다.',
  'A jog bends between 15° and 90°.':
    '조그 굽힘 각도는 15°에서 90° 사이여야 합니다.',
  "Pick the edge of a sheet plate's corner (between its two thickness faces).":
    '판금 플레이트 모서리(두 두께 면 사이)의 에지를 선택하세요.',
  'Pick the edge of a sheet plate’s corner (between its two thickness faces).':
    '판금 플레이트 모서리(두 두께 면 사이)의 에지를 선택하세요.',
  'Give the relief a size above 0.':
    '릴리프 크기는 0보다 커야 합니다.',
  'Select one mesh or solid body to slice.':
    '단면을 추출할 메시 또는 솔리드 바디 1개를 선택하세요.',
  'There is no body to hollow.':
    '속을 비울 바디가 없습니다.',
  'There is no body to fill.':
    '격자를 채울 바디가 없습니다.',
  'There is no body to split.':
    '분할할 바디가 없습니다.',
  'Select one planar, cylindrical, or smooth curved face on a solid body for Cell Grid.':
    '셀 그리드를 적용할 솔리드 바디의 평면, 원통면 또는 부드러운 곡면 1개를 선택하세요.',
  'Keep between 1 and 99% of the triangles.':
    '삼각형 유지 비율은 1%에서 99% 사이여야 합니다.',
  'Target triangle count must be at least 4.':
    '목표 삼각형 수는 최소 4개 이상이어야 합니다.',
  'Select a path curve first':
    '먼저 경로 곡선을 선택하세요',
  'Draw an open polyline or planar quadratic curve, then choose it in Path.':
    '열린 폴리라인이나 평면 2차 곡선을 그린 다음 경로에서 선택하세요.',
});

const NOTICE_TABLES: Readonly<Record<StudioLocale, Readonly<Record<string, string>> | null>> = Object.freeze({
  en: null,
  ko: NOTICE_TEXT_EXTRA_KO,
});

export function translateNoticeText(locale: StudioLocale, text: string): string {
  const table = NOTICE_TABLES[locale];
  if (!text) return text;
  const trimmed = text.trim();
  if (/^The kernel could not build this\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.kernelBuildFailedTitle');
  }
  if (/^Undo the last change, or adjust the values and try again\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.kernelBuildFailedHint');
  }
  if (/^Select one body to pattern\.?$/i.test(trimmed)) {
    return studioT(locale, 'prereq.reason.patternOneBody');
  }
  if (/^Select the current result of an unsuppressed cut, hole, union boss, or detail feature\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.pattern.selectFeatureSource');
  }
  if (/^A full round takes flat top faces,\s*facing up \(\+Z\)\.?$/i.test(trimmed)) {
    return studioT(locale, 'fullRound.error.topFacesOnly');
  }
  if (/^Pick the edges of the first chain \(or a face for all its edges\)\.?$/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.hint.firstChain');
  }
  if (/^B:\s*click the second chain/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.hint.secondChain');
  }
  if (/^Pairing:\s*once both chains are picked/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.hint.pairing');
  }
  if (/^That face has several loops of edges/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.error.multiLoopFace');
  }
  if (/^That edge is already on side A/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.error.alreadyOnSideA');
  }
  if (/^Edit Band surface$/i.test(trimmed)) {
    return studioT(locale, 'bandSurface.editTitle');
  }
  if (/^Select one planar face to cut the vent grill into\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.vent.pickFace');
  }
  if (/^Pick the two members of a frame the gusset joins\.?$/i.test(trimmed)) {
    return studioT(locale, 'frame.notice.pickTwoMembersForGusset');
  }
  if (/^The gusset does not fit that corner\b/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.gussetFit');
  }
  if (/^The end cap does not fit that end\b/i.test(trimmed)) {
    return studioT(locale, 'frame.notice.endCapDoesNotFit');
  }
  if (/a wall t > 0,\s*a voxel 0 < h/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.print.hollowParamsInvalid');
  }
  const hollowTooThickMatch = /no point of the part is deeper than the wall\s*\(([\d.]+)\s*mm\):\s*it is thinner than\s*([\d.]+)\s*mm everywhere/i.exec(trimmed);
  if (hollowTooThickMatch) {
    return studioT(locale, 'diagnostic.print.hollowTooThick', { wall: hollowTooThickMatch[1]!, twice: hollowTooThickMatch[2]! });
  }
  const bedFitsMatch = /The part\s*\(([^)]+?)\s*mm\)\s*fits\s+(.+?)\s+as it is/i.exec(trimmed);
  if (bedFitsMatch) {
    return studioT(locale, 'diagnostic.print.bedSplitFits', { dims: bedFitsMatch[1]!, printer: bedFitsMatch[2]! });
  }
  if (/^A connector needs d > 0\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.print.bedSplitConnectorInvalid');
  }
  if (/^Select one mesh body\b/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.selectOneMeshBody');
  }
  if (/^Watertight$/i.test(trimmed)) {
    return studioT(locale, 'mesh.notice.watertight');
  }
  const sectionCurvesMatch = /^Section curves @\s*(.+)$/i.exec(trimmed);
  if (sectionCurvesMatch) {
    return studioT(locale, 'mesh.notice.sectionCurvesAt', { value: sectionCurvesMatch[1]!.trim() });
  }
  if (/^The bead['’]s seam is not flat\.?$/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.beadSeamNotPlanar');
  }
  if (/^A coped or envelope-trimmed end meets its member along a curve:\s*a fillet bead there is not modelled\.?$/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.beadCopedCurveHint');
  }
  if (/^That joint takes no fillet bead\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.frameWeld.noFilletBead');
  }
  if (/^Use fillet on square-end\/gusset joints, groove on mitres, and corner on flush caps\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.frameWeld.beadTypeHint');
  }
  if (/^Butt joint would leave a gap\b/i.test(trimmed)) {
    return studioT(locale, 'frame.notice.buttJointGap');
  }
  if (/the mass is each line's whole/i.test(trimmed)) {
    return studioT(locale, 'frame.notice.bomMassEachLineWhole');
  }
  if (/^Thread nominal diameter does not fit this face\.?$/i.test(trimmed)) {
    return studioT(locale, 'thread.error.nominalDiameterTitle');
  }
  if (/^Nominal Ø must exceed hole bore Ø or match shaft Ø\.?$/i.test(trimmed)) {
    return studioT(locale, 'thread.error.nominalDiameterHint');
  }
  if (/^Select two or more open or closed sketches\s*\(Shift-click\)\s*for Loft surface\.?$/i.test(trimmed)) {
    return studioT(locale, 'surfaceLoft.pickTwoSketches');
  }
  if (/^Select two sketches\s*\(Shift-click:\s*Profile,\s*then Path\)\s*for Sweep surface\.?$/i.test(trimmed)) {
    return studioT(locale, 'surfaceSweep.pickTwoSketches');
  }
  if (/^Select 1 or more edges on a single body for the ruled surface\.?$/i.test(trimmed)) {
    return studioT(locale, 'ruledSurface.pickBodyEdges');
  }
  const circularParamMatch = /^Circular parameter dependency detected:\s*(.+)$/i.exec(trimmed);
  if (circularParamMatch) {
    return studioT(locale, 'param.error.circularDependency', { chain: circularParamMatch[1].trim() });
  }
  const nonFiniteParamMatch = /^parameter\s+([A-Za-z_][A-Za-z0-9_]*)\s+expression\s+"([^"]*)"\s+did not evaluate to a finite number\.?$/i.exec(trimmed);
  if (nonFiniteParamMatch) {
    return studioT(locale, 'param.error.nonFiniteExpression', { name: nonFiniteParamMatch[1], expr: nonFiniteParamMatch[2] });
  }
  if (/^Enter a positive length,\s*width and protrusion,\s*and a finite cent(?:re|er)\.?$/i.test(trimmed)) {
    return studioT(locale, 'rib.error.positiveDimensions');
  }
  if (/^Dimension must evaluate to a positive number\.?$/i.test(trimmed)) {
    return studioT(locale, 'sketch.error.positiveDimension');
  }
  if (/^Already horizontal\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.alreadyHorizontal');
  }
  const measuredMatch = /^Measured:\s*(.+)$/i.exec(trimmed);
  if (measuredMatch) {
    const cleanedVal = measuredMatch[1].replace(/\s+\bb\d+(?:_part\d+|_neg|_pos)?\b/g, '').trim();
    return studioT(locale, 'diagnostic.notice.measuredValue', { value: cleanedVal });
  }
  if (/The path bends too tightly for this profile/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepPathTooTight');
  }
  if (/^The Sweep section needs more clearance\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepClearanceTitle');
  }
  if (/^Use a smaller section, a gentler bend, or more separation between turns\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepClearanceHint');
  }
  if (/^The Sweep section cannot use this twist or scale\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepSectionLawTitle');
  }
  if (/^The Sweep crosses its own section\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepSelfIntersectsTitle');
  }
  if (/^Use a smaller section or a gentler bend\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.sweepSelfIntersectsHint');
  }
  const groupedPiecesMatch = /^Contains\s+(\d+)\s+separate\s+solid\s+pieces\s+grouped\s+as\s+one\s+body\s+[—-]\s+switch\s+Result\s+to\s+"Separate bodies"\s+to\s+keep\s+independent\s+solids\.?$/i.exec(trimmed);
  if (groupedPiecesMatch) {
    return studioT(locale, 'inspector.note.separateSolidPiecesGrouped', { count: groupedPiecesMatch[1] });
  }
  if (/^Revolve angle must be between [01]° and 360°\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.revolveAngleRange');
  }
  if (/^Enter an Angle greater than 0° and at most 360°\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.revolveAngleHint');
  }
  const curvePatternCountMatch = /^(?:\[VALUE\]\s*)?Curve pattern:\s*count must be an integer from 1 to (\d+)\.?$/i.exec(trimmed);
  if (curvePatternCountMatch) {
    return studioT(locale, 'diagnostic.notice.curvePatternCountRange', { max: curvePatternCountMatch[1] });
  }
  const sewNotOneShellMatch = /^(?:\[[A-Z_]+\]\s*)?(?:Sew:\s*)?the surfaces are not all joined into one shell(?:\s*\(([^)]+)\))?\.?$/i.exec(trimmed);
  if (sewNotOneShellMatch) {
    if (sewNotOneShellMatch[1]) {
      const surfaces = locale === 'ko'
        ? sewNotOneShellMatch[1].replace(/\bUnstitch\s+Surface\b/gi, '곡면 분리')
        : sewNotOneShellMatch[1];
      return studioT(locale, 'diagnostic.notice.sewNotOneShellWithSurfaces', { surfaces });
    }
    return studioT(locale, 'diagnostic.notice.sewNotOneShell');
  }
  const sewDoNotCloseMatch = /^(?:\[[A-Z_]+\]\s*)?(?:Sew:\s*)?the surfaces do not close:\s*(\d+)\s+edges?\s+meet no other surface\s*\(([^)]+)\)\.?$/i.exec(trimmed);
  if (sewDoNotCloseMatch) {
    const surfaces = locale === 'ko'
      ? sewDoNotCloseMatch[2]!.replace(/\bUnstitch\s+Surface\b/gi, '곡면 분리').replace(/\bsurfaces?\b/gi, '곡면')
      : sewDoNotCloseMatch[2]!;
    return studioT(locale, 'diagnostic.notice.sewDoNotClose', { count: sewDoNotCloseMatch[1]!, surfaces });
  }
  if (/^(?:\[ONE_BODY\]\s*)?Select one feature result to repeat\.?$/i.test(trimmed)) {
    return studioT(locale, 'prereq.reason.featurePatternSource');
  }
  const cutPatternCountMatch = /^(?:\[VALUE\]\s*)?Count must be a whole number from (\d+) to (\d+),\s*including the original cut\.?$/i.exec(trimmed);
  if (cutPatternCountMatch) {
    return studioT(locale, 'diagnostic.notice.cutPatternCountRange', { min: cutPatternCountMatch[1], max: cutPatternCountMatch[2] });
  }
  const featurePatternCountMatch = /^(?:\[VALUE\]\s*)?Count must be a whole number from (\d+) to (\d+),\s*including the original feature\.?$/i.exec(trimmed);
  if (featurePatternCountMatch) {
    return studioT(locale, 'diagnostic.notice.featurePatternCountRange', { min: featurePatternCountMatch[1], max: featurePatternCountMatch[2] });
  }
  const rectProductMatch = /^(?:\[VALUE\]\s*)?Each count must be from 1 to (\d+), and their product must be at most \1, including the original cut\.?$/i.exec(trimmed);
  if (rectProductMatch) {
    return studioT(locale, 'diagnostic.notice.rectCutPatternProductRange', { max: rectProductMatch[1] });
  }
  if (/^(?:\[VALUE\]\s*)?(?:Direction|Axis) must be X, Y or Z\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.patternDirectionAxis');
  }
  if (/^(?:\[VALUE\]\s*)?Select two different global directions X, Y or Z\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.patternTwoDiffDirections');
  }
  const patternSpacingMatch = /^(?:\[VALUE\]\s*)?Spacing must be positive and at most (\d+) mm\.?$/i.exec(trimmed);
  if (patternSpacingMatch) {
    return studioT(locale, 'diagnostic.notice.patternSpacingPositive', { max: patternSpacingMatch[1] });
  }
  const patternSpacing2Match = /^(?:\[VALUE\]\s*)?Second spacing must be positive and at most (\d+) mm\.?$/i.exec(trimmed);
  if (patternSpacing2Match) {
    return studioT(locale, 'diagnostic.notice.patternSecondSpacingPositive', { max: patternSpacing2Match[1] });
  }
  if (/^(?:\[VALUE\]\s*)?Span must be between 1° and 360°\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.notice.patternSpanRange');
  }
  if (/^Select one horizontal planar face \(top, bottom, or shell floor\) on a solid body\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.rib.selectFaceGuide');
  }
  if (/^Select the open rim face of a shelled enclosure body\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.lipGroove.pickFace');
  }
  if (/^(?:Sew:\s*)?tolerance must be between 0 and 1 mm\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.sew.toleranceRangeError');
  }
  if (/curved face grazes another at zero thickness/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessCurvedGraze.hint');
  }
  if (/^These bodies could not be joined into one solid\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.booleanJoinFailed.title');
  }
  if (/^Overlap the bodies clearly or keep them apart;\s*avoid edge\/point-only contact\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.booleanJoinFailed.hint');
  }
  if (/^(?:\[HOLE_SIZE\]\s*)?The countersink must be wider than the hole\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.holeCountersinkWider.title');
  }
  if (/^Shell does not support this face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shell.unsupportedFaceTitle');
  }
  const blendFaceShellMatch = /^Fillet or chamfer blend face "([^"]+)" cannot be left open in Shell; select a flat or curved body face instead\.?$/i.exec(trimmed);
  if (blendFaceShellMatch) {
    return studioT(locale, 'diagnostic.shell.blendFaceOpenHint', { name: blendFaceShellMatch[1] });
  }
  const sharpRegionsLocMatch = /^Two smooth regions meet at a sharp edge near (.+?) mm\. Shell does not support this junction\.?$/i.exec(trimmed);
  if (sharpRegionsLocMatch) {
    return studioT(locale, 'diagnostic.shell.sharpRegionsHint', { location: sharpRegionsLocMatch[1].trim() });
  }
  if (/^Two smooth regions meet at a sharp edge\. Shell does not support this junction\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shell.sharpRegionsHintNoLoc');
  }
  if (/^Select flat or straight cylindrical faces to open\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shell.legacyOpenFaceHint');
  }
  if (/^The selected face is not flat\b/i.test(trimmed)) {
    return studioT(locale, 'prereq.reason.holeNotFlat');
  }
  if (/^thickness must be positive\.?$/i.test(trimmed) || /^wall thickness must be positive\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shell.positiveThickness');
  }
  const leavesNoHollowMatch = /^a wall of ([\d.]+)\s*mm leaves no hollow\b/i.exec(trimmed);
  if (leavesNoHollowMatch) {
    return studioT(locale, 'diagnostic.shell.leavesNoHollow', { wall: leavesNoHollowMatch[1] });
  }
  if (/Surface emboss profile extends past the target face boundary/i.test(trimmed)) {
    return studioT(locale, 'emboss.error.profilePastBoundary');
  }
  if (/Surface emboss geometry folds or self-intersects at high curvature/i.test(trimmed)) {
    return studioT(locale, 'emboss.error.selfIntersects');
  }
  const blendBulgeMatch = /^Blend surface:\s*Bulge\s+([AB])\s+must be between\s+([\d.]+)\s+and\s+([\d.]+)\.?$/i.exec(trimmed);
  if (blendBulgeMatch) {
    return studioT(locale, 'blendSurface.bulgeRangeError', {
      side: blendBulgeMatch[1]!,
      min: blendBulgeMatch[2]!,
      max: blendBulgeMatch[3]!,
    });
  }
  if (/^Surface patch:\s*bulge must be a finite number in\s*\[\s*-2\s*,\s*2\s*\]\.?$/i.test(trimmed)) {
    return studioT(locale, 'surfacePatch.bulgeRangeError');
  }
  if (!table) return text;
  if (table[trimmed]) return table[trimmed];
  const pieceMatch = /^(?:Contains\s+)?(\d+)\s+(?:separate|disconnected)\s+solid\s+pieces?(?:\s+grouped\s+(?:as|under)\s+one\s+body)?(.*)$/i.exec(trimmed);
  if (pieceMatch) {
    return `${pieceMatch[1]}개의 분리된 솔리드 조각이 하나의 바디로 묶여 있습니다.`;
  }
  const dim3dMatch = /^([a-z0-9-]+)\s+requires\s+exactly\s+(\d+)\s+target\(s\)\.?$/i.exec(trimmed);
  if (dim3dMatch) {
    return `선택한 치수 유형에는 대상 ${dim3dMatch[2]}개가 필요합니다.`;
  }
  const localizedFaceRefs = text.replace(
    /\b((?:Extrude|Box|Cylinder|Revolve|Loft|Sweep|Shell|Draft|Fillet|Chamfer)\s+\d+\s+·\s+(?:Top|Bottom|Front|Back|Left|Right|Side\s*\d*)(?:\s+face)?)\b/g,
    (match) => translateHudStepText(locale, match),
  );
  return localizedFaceRefs
    .replace(/\bHeal through hole\b/gi, studioT(locale, 'deleteFace.healThroughHole'))
    .replace(/\bHeal chamfer\b/gi, studioT(locale, 'deleteFace.healChamfer'))
    .replace(/\bHeal fillet\b/gi, studioT(locale, 'deleteFace.healFillet'))
    .replace(/\bHEAL CHAMFER\b/g, studioT(locale, 'deleteFace.healChamfer'))
    .replace(/\bHEAL FILLET\b/g, studioT(locale, 'deleteFace.healFillet'))
    .replace(/\bC_CHF_(\d+)\b/g, (_, n: string) => `모따기 ${n}`)
    .replace(/\bR_FIL_(\d+)\b/g, (_, n: string) => `필렛 ${n}`)
    .replace(/,\s*repaired\b/gi, studioT(locale, 'mesh.notice.repairedSuffix'))
    .replace(/\bopen-path-sweep\b/gi, studioT(locale, 'diagnostic.notice.openPathSweep'))
    .replace(/\bThin extrude\b/gi, studioT(locale, 'diagnostic.notice.thinExtrude'))
    .replace(/\bExtrude\.height\b/g, `${studioT(locale, 'directEdit.inverse.node.extrude')} · ${studioT(locale, 'directEdit.inverse.param.height')}`)
    .replace(/\bAlready horizontal\.?/gi, studioT(locale, 'diagnostic.notice.alreadyHorizontal'));
}

/**
 * Localizes structural frame, end cap, gusset, and weld body notes emitted by `@barocss/cad-model`
 * via canonical JSON i18n keys (`inspector.note.frame*`, `frame.note.*`, #1991, #1993).
 */
export function localizeFrameBodyNoteText(raw: string, locale: StudioLocale): string | null {
  const trimmed = raw.trim();
  const translate = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) =>
    studioT(locale, key, vars);
  const frameAxisMatch = /^Line through its\s+([a-z-]+)(?:,\s*moved\s*\(([^)]+)\))?;\s*section x\s*([^,]+),\s*y\s*([^;(]+?)(?:\s*\(rolled\s*([0-9.+-]+)°\))?(?:;\s*the line runs along up,\s*so y follows\s*(.+))?$/i.exec(trimmed);
  if (frameAxisMatch) {
    const rawAnchor = frameAxisMatch[1]!.toLowerCase();
    const anchorKeyMap = {
      centroid: 'inspector.note.frameAnchor.centroid',
      'top-left': 'inspector.note.frameAnchor.topLeft',
      'top-center': 'inspector.note.frameAnchor.topCenter',
      'top-right': 'inspector.note.frameAnchor.topRight',
      'middle-left': 'inspector.note.frameAnchor.middleLeft',
      'middle-right': 'inspector.note.frameAnchor.middleRight',
      'bottom-left': 'inspector.note.frameAnchor.bottomLeft',
      'bottom-center': 'inspector.note.frameAnchor.bottomCenter',
      'bottom-right': 'inspector.note.frameAnchor.bottomRight',
    } as const;
    const anchorKey = Object.hasOwn(anchorKeyMap, rawAnchor)
      ? anchorKeyMap[rawAnchor as keyof typeof anchorKeyMap]
      : undefined;
    return translate('inspector.note.frameAxisLine', {
      anchor: anchorKey ? translate(anchorKey) : frameAxisMatch[1]!,
      moved: frameAxisMatch[2] ? translate('inspector.note.frameAxisMoved', { offset: frameAxisMatch[2].trim() }) : '',
      xAxis: frameAxisMatch[3]!.trim(),
      yAxis: frameAxisMatch[4]!.trim(),
      rolled: frameAxisMatch[5] ? translate('inspector.note.frameAxisRolled', { deg: frameAxisMatch[5] }) : '',
      upFallback: frameAxisMatch[6] ? translate('inspector.note.frameAxisUpFallback', { axis: frameAxisMatch[6].trim() }) : '',
    });
  }
  const frameEndsMatch = /^Ends:\s*(.+)$/i.exec(trimmed);
  if (frameEndsMatch) {
    const localizeSingleEnd = (seg: string): string => {
      const trimmedSeg = seg.trim();
      const endPrefix = /^(start|end)\s+(.+)$/i.exec(trimmedSeg);
      if (!endPrefix) return trimmedSeg;
      const endLabel = endPrefix[1]!.toLowerCase() === 'start'
        ? translate('frame.note.endStart')
        : translate('frame.note.endEnd');
      let rest = endPrefix[2]!.trim();
      const extras: string[] = [];
      const vNotchMatch = /,\s*V depth\s+([0-9.]+)\s*mm,\s*included angle\s+([0-9.]+)°$/i.exec(rest);
      if (vNotchMatch) {
        extras.unshift(translate('inspector.note.frameEnd.vNotch', { depth: vNotchMatch[1]!, angle: vNotchMatch[2]! }));
        rest = rest.slice(0, vNotchMatch.index).trim();
      }
      const holeSawMatch = /,\s*hole saw diameter\s+([0-9.]+)\s*mm,\s*signed offset\s+([0-9.+-]+)\s*mm$/i.exec(rest);
      if (holeSawMatch) {
        extras.unshift(translate('inspector.note.frameEnd.holeSaw', { dia: holeSawMatch[1]!, offset: holeSawMatch[2]! }));
        rest = rest.slice(0, holeSawMatch.index).trim();
      }
      const weldGapMatch = /,\s*weld gap\s+([0-9.]+)\s*mm$/i.exec(rest);
      if (weldGapMatch) {
        extras.unshift(translate('inspector.note.frameEnd.weldGap', { gap: weldGapMatch[1]! }));
        rest = rest.slice(0, weldGapMatch.index).trim();
      }
      let bodyText = rest;
      const mitreM = /^mitre\s+([0-9.]+)°\s+with member\s+(\d+)$/i.exec(rest);
      const buttAngleM = /^butt on member\s+(\d+)\s*\(([0-9.]+)° from square\)$/i.exec(rest);
      const buttM = /^butt on member\s+(\d+)$/i.exec(rest);
      const throughM = /^through,\s*([0-9.]+)\s*mm past point\s+(\d+)\s+over member\s+(\d+)$/i.exec(rest);
      const copeM = /^coped to member\s+(\d+)$/i.exec(rest);
      const trimMembersM = /^trimmed to members?\s+([0-9,\s]+)\s*\((\d+)\s+in order\)$/i.exec(rest);
      const trimPlaneAngleM = /^trimmed to a plane\s*\(([0-9.]+)° from square\)$/i.exec(rest);
      if (mitreM) bodyText = translate('inspector.note.frameEnd.mitre', { angle: mitreM[1]!, member: mitreM[2]! });
      else if (buttAngleM) bodyText = translate('inspector.note.frameEnd.buttAngle', { member: buttAngleM[1]!, angle: buttAngleM[2]! });
      else if (buttM) bodyText = translate('inspector.note.frameEnd.butt', { member: buttM[1]! });
      else if (throughM) bodyText = translate('inspector.note.frameEnd.through', { extended: throughM[1]!, point: throughM[2]!, member: throughM[3]! });
      else if (copeM) bodyText = translate('inspector.note.frameEnd.cope', { member: copeM[1]! });
      else if (trimMembersM) bodyText = translate('inspector.note.frameEnd.trimMembers', { members: trimMembersM[1]!.trim(), rank: trimMembersM[2]! });
      else if (trimPlaneAngleM) bodyText = translate('inspector.note.frameEnd.trimPlaneAngle', { angle: trimPlaneAngleM[1]! });
      else if (/^trimmed to a plane$/i.test(rest)) bodyText = translate('inspector.note.frameEnd.trimPlane');
      else if (/^trimmed to a body$/i.test(rest)) bodyText = translate('inspector.note.frameEnd.trimBody');
      else if (/^notch$/i.test(rest)) bodyText = translate('inspector.note.frameEnd.notch');
      else if (/^square$/i.test(rest)) bodyText = translate('inspector.note.frameEnd.square');
      return `${endLabel}: ${[bodyText, ...extras].join(', ')}`;
    };
    const localizedEnds = frameEndsMatch[1]!.split(';').map(localizeSingleEnd).join(' · ');
    return translate('inspector.note.frameEnds', { ends: localizedEnds });
  }
  const frameMultiOverlapMatch = /^Point\s+(\d+):\s*(\d+)\s+members meet,\s*left square and overlapping/i.exec(trimmed);
  if (frameMultiOverlapMatch) {
    return translate('inspector.note.frameMultiOverlapWarn', {
      point: frameMultiOverlapMatch[1]!,
      count: frameMultiOverlapMatch[2]!,
    });
  }
  const frameOuterEstMatch = /^Estimates,\s*not\s+your\s+stock['’]s:\s*outerRadius\s+([0-9.]+)\s*mm\s*[—–-]/i.exec(trimmed);
  if (frameOuterEstMatch) {
    return translate('inspector.note.frameOuterRadiusEstimate', { radius: frameOuterEstMatch[1]! });
  }
  const frameGeneralEstMatch = /^Estimates,\s*not\s+your\s+stock['’]s:\s*(.+?)\s*[—–-]\s*the palette['’]s first try/i.exec(trimmed);
  if (frameGeneralEstMatch) {
    return translate('inspector.note.frameEstimatesList', { items: frameGeneralEstMatch[1]!.trim() });
  }
  const frameFollowsMatch = /^Follows\s+(.+?)['’]s\s+sketch\s+(.+?)\s*\(revision\s+([^)]+)\)$/i.exec(trimmed);
  if (frameFollowsMatch) {
    return translate('inspector.note.frameFollowsSketch', {
      part: frameFollowsMatch[1]!,
      sketch: frameFollowsMatch[2]!,
      revision: frameFollowsMatch[3]!,
    });
  }
  const endCapSeamMatch = /^Seam\s+([0-9.]+)\s*mm\s+round\s+its\s+(outline|bore)\s*\(exact\)$/i.exec(trimmed);
  if (endCapSeamMatch) {
    return translate(
      endCapSeamMatch[2]!.toLowerCase() === 'outline'
        ? 'inspector.note.endCapSeamOutline'
        : 'inspector.note.endCapSeamBore',
      { length: endCapSeamMatch[1]! },
    );
  }
  const gussetSummaryMatch = /^Gusset at point\s+(\d+),\s*between members\s+(\d+)\s+and\s+(\d+)\s*\(([0-9.]+)°\):\s*legs\s+([0-9.]+)\s+and\s+([0-9.]+)(?:,\s*corner clipped\s+[0-9.]+)?,\s*([0-9.]+)\s+thick/i.exec(trimmed);
  if (gussetSummaryMatch) {
    return translate('inspector.note.gussetSummary', {
      point: gussetSummaryMatch[1]!,
      m1: gussetSummaryMatch[2]!,
      m2: gussetSummaryMatch[3]!,
      angle: gussetSummaryMatch[4]!,
      l1: gussetSummaryMatch[5]!,
      l2: gussetSummaryMatch[6]!,
      thickness: gussetSummaryMatch[7]!,
    });
  }
  const plateVolMatch = /^Plate\s+([0-9.]+)\s*mm²\s*×\s*([0-9.]+):\s*([0-9.]+)\s*mm³$/i.exec(trimmed);
  if (plateVolMatch) {
    return translate('inspector.note.plateVolume', {
      area: plateVolMatch[1]!,
      thickness: plateVolMatch[2]!,
      volume: plateVolMatch[3]!,
    });
  }
  const weldSeamMatch = /^Seam\s+([0-9.]+)\s*mm(?:\s+with the bore)?;\s*owned bead\s+([0-9.]+)\s*mm³;\s*nominal\s+([0-9.]+)\s*mm³/i.exec(trimmed);
  if (weldSeamMatch) {
    return translate('inspector.note.weldSeamSummary', {
      length: weldSeamMatch[1]!,
      volume: weldSeamMatch[2]!,
      nominal: weldSeamMatch[3]!,
    });
  }
  return null;
}

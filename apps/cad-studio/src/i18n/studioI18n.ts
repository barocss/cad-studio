import { enMessages as enJson, koMessages as koJson } from './locales/index.js';

export type StudioLocale = 'en' | 'ko';

const RECOVERY_RETURN_EN = {
  'recovery.savedTitle': 'Last saved document ({time})',
  'recovery.savedHint': 'Return to your last saved working document ({fileName}).',
  'recovery.reopen': 'Return to document',
} as const;

const RECOVERY_RETURN_KO: Record<keyof typeof RECOVERY_RETURN_EN, string> = {
  'recovery.savedTitle': '최근 저장 문서 ({time})',
  'recovery.savedHint': '직전에 저장한 작업 문서({fileName})로 바로 복귀할 수 있습니다.',
  'recovery.reopen': '문서로 복귀',
};

const EN_EXTRA_MESSAGES = {
  'diagnostic.shellRegionsSharp.title': 'Shell cannot cross a sharp transition edge',
  'diagnostic.shellRegionsSharp.hint': 'Apply Shell before Fillet or Chamfer, choose a different face to open, reduce wall thickness, or select the whole body for a closed Shell.',
  'diagnostic.shellRegionsSharp.loftRuledHint': 'Multi-section Ruled Loft has sharp transition edges between sections. Try switching Loft to Smooth, selecting a different face to open, or reducing wall thickness.',
  'diagnostic.shellRegionsSharp.badge': 'Sharp edge limit',
  'diagnostic.shellOpeningLimit.title': 'This opening reaches a Shell limit',
  'diagnostic.shellOpeningLimit.hint': 'Cancel Shell, then select another face to open or select the body to try a closed Shell.',
  'diagnostic.shellNotClosed.title': 'Shell could not close the offset cavity',
  'diagnostic.shellNotClosed.hint': 'Reduce the wall thickness, apply Shell before Fillet or Chamfer, or select another opening face.',
  'diagnostic.shellNotClosed.badge': 'Shell offset limit',
  'params.drivenStaleBadge': 'Stale',
  'params.drivenFreshBadge': 'Driven',
  'params.drivenStalePendingHint': 'Model changed — pending re-evaluation.',
  'clearance.promoteVariable': 'Promote',
  'clearance.promoteNamePlaceholder': 'gap_mm',
  'clearance.promoteAria': 'Promote gap to parameter',
  'fillet.rejectedEdgesHint': 'Picked edges stay selected so you can lower the radius, or clear them below.',
  'fillet.rejectedEdgesNonPositiveHint': 'Picked edges stay selected so you can enter a positive radius greater than 0, or clear them below.',
  'fillet.clearPickedEdges': 'Clear picked edges ({count})',
  'direct.selectAllSurfaces': 'Select all surfaces ({count})',
  'numberRange.screwWinding': 'Nonzero turn from −{limit}° to +{limit}° within the model range',
  'numberRange.screwTurns': 'Positive pitch within the model range, with an axial advance above {tolerance} mm',
  'numberRange.signedAngleNonzero': 'Nonzero turn from −{limit}° to +{limit}°',
  'numberRange.signedAngle': 'From −{limit}° to +{limit}°',
  'numberRange.pipeAngle': 'Greater than 0° and at most 180°',
  'numberRange.scaleFactor': 'Unitless factor · greater than 0 and at most 1000',
  'numberRange.draftAngle': 'Greater than −45° and less than 45°, excluding 0°',
  'numberRange.chamferAngle': 'Greater than 0° and less than 90°',
  'numberRange.threadLength': '0 mm or greater · use 0 for the whole face',
  'numberRange.nonnegativeMm': '0 mm or greater',
  'numberRange.nonnegative': '0 mm or greater · use 0 for the same radius',
  'numberRange.openUnit': 'Unitless section shape · greater than 0 and less than 1',
  'numberRange.smoothTurnWidth': 'Greater than {min} mm and at most {max} mm',
  'numberRange.alignGap': 'From −{limit} to {limit} mm',
  'numberRange.alignSpin': 'From −360° to 360°',
  'numberRange.positive': 'Greater than 0 mm',
  'numberRange.nonzero': 'Any number except 0 mm',
  'sketch.equationCurve.finiteBounds': 'Enter finite bounds and non-empty formulas for the equation curve.',
  'sketch.equationCurve.unknownIdentifier': 'Unknown identifier: {name}',
  'sketch.equationCurve.unexpectedEnd': 'Unexpected end of expression.',
  'sketch.equationCurve.unclosedParen': 'Unclosed parenthesis in expression.',
  'sketch.equationCurve.invalidBounds': 'Start bound must be less than end bound.',
  'sketch.equationCurve.nonFiniteResult': 'Expression result is not a finite number.',
  'diagnostic.badge.selection': 'Selection',
  'diagnostic.badge.geometry': 'Geometry',
  'diagnostic.validation.unknownParameter': 'Unknown parameter: {name}',
  'diagnostic.validation.holeMissesBody': 'The hole misses the body',
  'diagnostic.validation.holeMoveOntoFace': 'Move the hole onto the face.',
  'diagnostic.validation.holeMissesBodyAt': 'Hole {index} of {total} at {coords} ({axis}) misses the body. Adjust Centre or pattern spacing so every hole lands on the face.',
  'sketch.status.equationCurveIncomplete': 'Equation curve · incomplete formula or bounds',
  'sketch.status.equationCurveClosed': 'Equation curve · closed ({mode})',
  'sketch.status.equationCurveOpen': 'Equation curve · open ({mode})',
  'mathExpr.enterNumberOrFormula': 'Enter a number or formula.',
  'mathExpr.unexpectedChar': 'Unexpected character "{char}".',
  'mathExpr.unexpectedClosingParen': 'Unexpected closing parenthesis ")".',
  'mathExpr.missingClosingParen': 'Missing closing parenthesis ")".',
  'mathExpr.incompleteFormula': 'Incomplete formula.',
  'mathExpr.invalidSyntax': 'Invalid formula syntax.',
  'mathExpr.divideByZero': 'Cannot divide by zero.',
  'mathExpr.unknownParameter': 'Unknown parameter "{name}".',
  'mathExpr.invalidParameterValue': 'Parameter "{name}" is not a valid number.',
  'mathExpr.nonFiniteResult': 'Formula result is not finite.',
  'diagnostic.validation.pickFace': 'Select a face',
  'diagnostic.validation.enterFiniteNumber': 'Enter a finite number.',
  'diagnostic.field.radius': 'Radius',
  'diagnostic.field.endRadius': 'End radius',
  'diagnostic.field.distance': 'Distance',
  'diagnostic.field.distance2': 'Distance 2',
  'diagnostic.field.diameter': 'Diameter',
  'diagnostic.field.length': 'Length',
  'diagnostic.field.thickness': 'Thickness',
  'diagnostic.field.wallThickness': 'Wall thickness',
  'diagnostic.field.angle': 'Angle',
  'diagnostic.field.depth': 'Depth',
  'diagnostic.field.width': 'Width',
  'diagnostic.field.height': 'Height',
  'diagnostic.field.pitch': 'Pitch',
  'diagnostic.field.scaleFactor': 'Scale factor',
  'diagnostic.field.factor': 'Factor',
  'diagnostic.field.offset': 'Offset',
  'diagnostic.field.count': 'Count',
  'diagnostic.field.clearance': 'Clearance',
  'diagnostic.field.draftAngle': 'Draft angle',
  'diagnostic.field.bendRadius': 'Bend radius',
  'diagnostic.field.legSize': 'Leg size',
  'diagnostic.field.holeDiameter': 'Hole diameter',
  'diagnostic.field.drillDepth': 'Drill depth',
  'mate.kind.fastened': 'Fastened',
  'mate.kind.coincident': 'Coincident',
  'mate.kind.concentric': 'Concentric',
  'mate.kind.distance': 'Distance',
  'mate.kind.angle': 'Angle',
  'mate.kind.tangent': 'Tangent',
  'mate.kind.parallel': 'Parallel',
  'mate.kind.perpendicular': 'Perpendicular',
  'mate.kind.lock': 'Lock',
  'mate.kind.ball': 'Ball',
  'mate.kind.universal': 'Universal',
  'mate.kind.cylindrical': 'Cylindrical',
  'mate.kind.path': 'Path',
  'mate.kind.slot': 'Slot',
  'mate.kind.gear': 'Gear',
  'mate.kind.rack-pinion': 'Rack-and-pinion',
  'mate.kind.screw': 'Screw',
  'mate.kind.cam': 'Cam',
  'mate.draftHelp.universal': '2 free turns: Stays Z is perpendicular to Moves X. Origins coincide.',
  'mate.draftHelp.cylindrical': '1 free turn and 1 free slide along aligned connector Z axes.',
  'mate.draftHelp.path': 'Pick a curve, edge, or slot on the fixed part, then a reference on the moving part. Scrub u/s in the inspector or drag in the viewport.',
  'mate.draftHelp.slot': 'Pick a straight or arc slot on the fixed part, then a cylindrical pin or axis on the moving part. Travel clamps at both slot ends.',
  'mate.draftHelp.gear': 'Pick rotary axes on Gear A and Gear B. Ratio = teethA / teethB; Reverse switches between external (opposite) and internal (same) spin.',
  'mate.draftHelp.rackPinion': 'Pick the pinion rotary axis (1), then the rack linear direction (2). Moves rack by Δx = ±R · Δθ.',
  'mate.draftHelp.screw': 'Pick two coaxial cylindrical axes. Couples rotation and axial travel by pitchMmPerRev and thread handedness.',
  'mate.drive.ratio': 'Ratio u (0 – 1)',
  'mate.drive.arcLengthRange': 'Arc length s (0 – {total} mm)',
  'mate.drive.freeDrag': 'Free drag (viewport)',
  'mate.drive.arcLength': 'Arc length s',
  'mate.drive.positionU': 'Position u',
  'mate.drive.driveTheta': 'Drive θ',
  'mate.drive.driveAngle': 'Drive angle',
  'mate.drive.pinionAngleUnit': 'Pinion angle θ (°)',
  'mate.drive.rackTravelUnit': 'Rack travel x (mm)',
  'mate.drive.rackTravelX': 'Rack travel x',
  'mate.drive.pinionAngleTheta': 'Pinion angle θ',
  'mate.drive.rackTravel': 'Rack travel',
  'mate.drive.pinionAngle': 'Pinion angle',
  'mate.drive.rotationUnit': 'Rotation θ (°)',
  'mate.drive.axialTravelUnit': 'Axial travel z (mm)',
  'mate.drive.axialTravelZ': 'Axial travel z',
  'mate.drive.rotationTheta': 'Rotation θ',
  'mate.drive.axialTravel': 'Axial travel',
  'mate.drive.rotation': 'Rotation',
  'mate.orientWord.free': 'free',
  'mate.orientWord.tangent': 'tangent',
  'mate.orientWord.upLocked': 'up-locked',
  'mate.slotKind.arc': 'arc',
  'mate.slotKind.straight': 'straight',
  'mate.freedom.path': 'Follows curve ({total} mm) with {orientation} orientation. Scrub slider or drag part in viewport.',
  'mate.freedom.slot': 'Pin travels inside {slotKind} slot (0 – {total} mm) and clamps at both ends.',
  'mate.freedom.gearInternal': 'Internal mesh (same spin direction) with ratio {ratio}:1.',
  'mate.freedom.gearExternal': 'External mesh (opposite spin direction) with ratio {ratio}:1.',
  'mate.freedom.rackPinion': 'Couples pinion rotation and rack travel by Δx = {sign}R · Δθ (R = {radius} mm).',
  'mate.freedom.screw': 'Helical coupling: 1 turn = {sign}{pitch} mm/rev ({hand}).',
  'mate.freedom.fastened': '0 DoF: the connector origins, Z and X stay aligned.',
  'mate.freedom.cylindrical': '1 free turn and 1 free slide along aligned connector Z axes. Mate connector limits are unavailable. Robot motion uses one axial slide and one rotation with a logical intermediate link. Coupled mates and closed loops are unsupported.',
  'mate.freedom.universal': '2 free turns: Stays Z is perpendicular to Moves X. Origins coincide. Mate connector limits are unavailable. Robot motion uses two rotation axes and a logical intermediate link. Coupled mates and closed loops are unsupported.',
  'mate.freedom.ball': '3 free turns: only the connector origins coincide.',
  'mate.freedom.lock': 'Moves with {part} as one piece, where it stood when locked.',
  'mate.summary.free': 'free',
  'mate.hand.left': 'left-hand',
  'mate.hand.right': 'right-hand',
} as const;

const KO_EXTRA_MESSAGES: Record<keyof typeof EN_EXTRA_MESSAGES, string> = {
  'diagnostic.shellRegionsSharp.title': '날카로운 경계 모서리가 있어 쉘을 적용할 수 없습니다',
  'diagnostic.shellRegionsSharp.hint': '필렛·모따기를 적용하기 전에 먼저 쉘을 실행하거나, 다른 면을 개구면으로 선택하고 벽 두께를 줄이거나 바디 전체를 선택해 닫힌 쉘을 시도하세요.',
  'diagnostic.shellRegionsSharp.loftRuledHint': '다단 직선(Ruled) 로프트의 단면 경계에 날카로운 곡면 모서리가 있습니다. 로프트 옵션을 “부드럽게(Smooth)”로 변경하거나 다른 개구면을 선택하고 벽 두께를 줄여 보세요.',
  'diagnostic.shellRegionsSharp.badge': '경계 모서리 제한',
  'diagnostic.shellOpeningLimit.title': '선택한 개구면이 쉘 생성 한계에 도달했습니다',
  'diagnostic.shellOpeningLimit.hint': '쉘을 취소한 뒤 다른 면을 개구면으로 선택하거나, 바디 전체를 선택해 닫힌 쉘을 시도하세요.',
  'diagnostic.shellNotClosed.title': '쉘 내부 오프셋 면을 닫을 수 없습니다',
  'diagnostic.shellNotClosed.hint': '벽 두께를 줄이거나 필렛·모따기 전에 쉘을 먼저 적용하고, 다른 개구면을 선택해 다시 시도하세요.',
  'diagnostic.shellNotClosed.badge': '오프셋 제한',
  'params.drivenStaleBadge': '낡음',
  'params.drivenFreshBadge': '측정됨',
  'params.drivenStalePendingHint': '모델이 변경되어 재계산 대기 중입니다.',
  'clearance.promoteVariable': '변수화',
  'clearance.promoteNamePlaceholder': '틈새 변수명',
  'clearance.promoteAria': '틈새 측정값을 파라미터로 승격',
  'fillet.rejectedEdgesHint': '반지름을 낮춰 재시도할 수 있도록 선택한 모서리를 유지했습니다. 아래에서 한 번에 해제할 수 있습니다.',
  'fillet.rejectedEdgesNonPositiveHint': '0보다 큰 양수 반지름을 입력해 재시도할 수 있도록 선택한 모서리를 유지했습니다. 아래에서 한 번에 해제할 수 있습니다.',
  'fillet.clearPickedEdges': '선택 모서리 모두 해제 ({count})',
  'direct.selectAllSurfaces': '곡면 전체 선택 ({count})',
  'numberRange.screwWinding': '모델 범위 내 −{limit}° ~ +{limit}° (0° 제외)',
  'numberRange.screwTurns': '모델 범위 내 양수 피치 (축 방향 전진 {tolerance} mm 초과)',
  'numberRange.signedAngleNonzero': '0° 제외 −{limit}° ~ +{limit}°',
  'numberRange.signedAngle': '−{limit}° ~ +{limit}°',
  'numberRange.pipeAngle': '0° 초과 180° 이하',
  'numberRange.scaleFactor': '단위 없는 배율 · 0 초과 1000 이하',
  'numberRange.draftAngle': '−44° ~ 44° (0° 제외 · 반대 면과 겹치기 전까지)',
  'numberRange.chamferAngle': '0° 초과 90° 미만',
  'numberRange.threadLength': '0 mm 이상 · 0 입력 시 전체 면 적용',
  'numberRange.nonnegativeMm': '0 mm 이상',
  'numberRange.nonnegative': '0 mm 이상 · 0 입력 시 동일 반지름',
  'numberRange.openUnit': '단위 없는 단면 형상 · 0 초과 1 미만',
  'numberRange.smoothTurnWidth': '{min} mm 초과 {max} mm 이하',
  'numberRange.alignGap': '−{limit} ~ {limit} mm',
  'numberRange.alignSpin': '−360° ~ 360°',
  'numberRange.positive': '0 mm보다 큰 값',
  'numberRange.nonzero': '0 mm를 제외한 숫자',
  'sketch.equationCurve.finiteBounds': '수식 곡선에 유한한 범위와 비어 있지 않은 수식을 입력하세요.',
  'sketch.equationCurve.unknownIdentifier': '알 수 없는 식별자: {name}',
  'sketch.equationCurve.unexpectedEnd': '수식이 완전하지 않습니다.',
  'sketch.equationCurve.unclosedParen': '닫히지 않은 괄호가 있습니다.',
  'sketch.equationCurve.invalidBounds': '시작 값은 끝 값보다 작아야 합니다.',
  'sketch.equationCurve.nonFiniteResult': '수식 계산 결과가 유한한 숫자가 아닙니다.',
  'diagnostic.badge.selection': '선택',
  'diagnostic.badge.geometry': '형상',
  'diagnostic.validation.unknownParameter': '알 수 없는 파라미터: {name}',
  'diagnostic.validation.holeMissesBody': '구멍이 바디를 벗어났습니다',
  'diagnostic.validation.holeMoveOntoFace': '구멍 위치를 바디 면 안쪽으로 옮겨 주세요.',
  'diagnostic.validation.holeMissesBodyAt': '{total}개 중 {index}번 구멍({coords}, {axis})이 바디를 벗어났습니다. 모든 구멍이 면 위에 놓이도록 중심 또는 패턴 간격을 조정하세요.',
  'sketch.status.equationCurveIncomplete': '방정식 곡선 · 수식 또는 범위가 불완전합니다',
  'sketch.status.equationCurveClosed': '방정식 곡선 · 닫힘 ({mode})',
  'sketch.status.equationCurveOpen': '방정식 곡선 · 열림 ({mode})',
  'mathExpr.enterNumberOrFormula': '숫자 또는 수식을 입력하세요.',
  'mathExpr.unexpectedChar': '예상치 못한 문자 "{char}"입니다.',
  'mathExpr.unexpectedClosingParen': '예상치 못한 닫는 괄호 ")"입니다.',
  'mathExpr.missingClosingParen': '닫는 괄호 ")"가 누락되었습니다.',
  'mathExpr.incompleteFormula': '수식이 불완전합니다.',
  'mathExpr.invalidSyntax': '수식 구문이 올바르지 않습니다.',
  'mathExpr.divideByZero': '0으로 나눌 수 없습니다.',
  'mathExpr.unknownParameter': '알 수 없는 파라미터 "{name}"입니다.',
  'mathExpr.invalidParameterValue': '파라미터 "{name}"의 값이 올바른 숫자가 아닙니다.',
  'mathExpr.nonFiniteResult': '수식 결과가 유한한 숫자가 아닙니다.',
  'diagnostic.validation.pickFace': '면을 선택하세요',
  'diagnostic.validation.enterFiniteNumber': '유한한 숫자를 입력하세요.',
  'diagnostic.field.radius': '반지름',
  'diagnostic.field.endRadius': '끝 반지름',
  'diagnostic.field.distance': '거리',
  'diagnostic.field.distance2': '거리 2',
  'diagnostic.field.diameter': '지름',
  'diagnostic.field.length': '길이',
  'diagnostic.field.thickness': '두께',
  'diagnostic.field.wallThickness': '벽 두께',
  'diagnostic.field.angle': '각도',
  'diagnostic.field.depth': '깊이',
  'diagnostic.field.width': '너비',
  'diagnostic.field.height': '높이',
  'diagnostic.field.pitch': '피치',
  'diagnostic.field.scaleFactor': '배율',
  'diagnostic.field.factor': '배율',
  'diagnostic.field.offset': '오프셋',
  'diagnostic.field.count': '개수',
  'diagnostic.field.clearance': '틈새',
  'diagnostic.field.draftAngle': '기울기 각도',
  'diagnostic.field.bendRadius': '굽힘 반지름',
  'diagnostic.field.legSize': '다리 크기',
  'diagnostic.field.holeDiameter': '구멍 지름',
  'diagnostic.field.drillDepth': '드릴 깊이',
  'mate.kind.fastened': '고정',
  'mate.kind.coincident': '일치',
  'mate.kind.concentric': '동심',
  'mate.kind.distance': '거리',
  'mate.kind.angle': '각도',
  'mate.kind.tangent': '접선',
  'mate.kind.parallel': '평행',
  'mate.kind.perpendicular': '수직',
  'mate.kind.lock': '잠금',
  'mate.kind.ball': '볼',
  'mate.kind.universal': '유니버설',
  'mate.kind.cylindrical': '원통',
  'mate.kind.path': '경로',
  'mate.kind.slot': '슬롯',
  'mate.kind.gear': '기어',
  'mate.kind.rack-pinion': '래크 앤 피니언',
  'mate.kind.screw': '스크루',
  'mate.kind.cam': '캠',
  'mate.draftHelp.universal': '자유 회전 2개: 고정 Z축과 이동 X축이 수직이며 원점이 일치합니다.',
  'mate.draftHelp.cylindrical': '정렬된 커넥터 Z축을 따라 자유 회전 1개와 자유 슬라이드 1개가 허용됩니다.',
  'mate.draftHelp.path': '고정 부품의 곡선, 모서리 또는 슬롯을 선택한 뒤 이동 부품의 참조를 선택하세요. 인스펙터에서 u/s를 조절하거나 뷰포트에서 드래그할 수 있습니다.',
  'mate.draftHelp.slot': '고정 부품의 직선 또는 호 슬롯을 선택한 뒤 이동 부품의 원통 핀 또는 축을 선택하세요. 이동 범위는 슬롯 양 끝에서 제한됩니다.',
  'mate.draftHelp.gear': '기어 A와 기어 B의 회전축을 선택하세요. 기어비 = teethA / teethB이며, 반전으로 외접(반대 방향)과 내접(같은 방향) 회전을 전환합니다.',
  'mate.draftHelp.rackPinion': '피니언 회전축(1)을 선택한 뒤 래크 직선 방향(2)을 선택하세요. 래크는 Δx = ±R · Δθ 만큼 이동합니다.',
  'mate.draftHelp.screw': '동축인 두 원통 축을 선택하세요. pitchMmPerRev와 나사 방향에 따라 회전과 축 방향 이동이 연동됩니다.',
  'mate.drive.ratio': '비율 u (0 – 1)',
  'mate.drive.arcLengthRange': '호 길이 s (0 – {total} mm)',
  'mate.drive.freeDrag': '자유 드래그 (뷰포트)',
  'mate.drive.arcLength': '호 길이 s',
  'mate.drive.positionU': '위치 u',
  'mate.drive.driveTheta': '구동 θ',
  'mate.drive.driveAngle': '구동 각도',
  'mate.drive.pinionAngleUnit': '피니언 각도 θ (°)',
  'mate.drive.rackTravelUnit': '래크 이동 x (mm)',
  'mate.drive.rackTravelX': '래크 이동 x',
  'mate.drive.pinionAngleTheta': '피니언 각도 θ',
  'mate.drive.rackTravel': '래크 이동',
  'mate.drive.pinionAngle': '피니언 각도',
  'mate.drive.rotationUnit': '회전 θ (°)',
  'mate.drive.axialTravelUnit': '축 이동 z (mm)',
  'mate.drive.axialTravelZ': '축 이동 z',
  'mate.drive.rotationTheta': '회전 θ',
  'mate.drive.axialTravel': '축 이동',
  'mate.drive.rotation': '회전',
  'mate.orientWord.free': '자유',
  'mate.orientWord.tangent': '접선',
  'mate.orientWord.upLocked': '상단 고정',
  'mate.slotKind.arc': '호',
  'mate.slotKind.straight': '직선',
  'mate.freedom.path': '곡선({total} mm)을 따라 {orientation} 방향으로 이동합니다. 슬라이더를 조절하거나 뷰포트에서 부품을 드래그하세요.',
  'mate.freedom.slot': '핀이 {slotKind} 슬롯(0 – {total} mm) 내부에서 이동하며 양 끝에서 제한됩니다.',
  'mate.freedom.gearInternal': '내접 기어(같은 회전 방향), 비율 {ratio}:1.',
  'mate.freedom.gearExternal': '외접 기어(반대 회전 방향), 비율 {ratio}:1.',
  'mate.freedom.rackPinion': '피니언 회전과 래크 이동이 Δx = {sign}R · Δθ (R = {radius} mm)로 연동됩니다.',
  'mate.freedom.screw': '나선 연동: 1회전 = {sign}{pitch} mm/rev ({hand}).',
  'mate.freedom.fastened': '자유도 0: 커넥터 원점과 Z, X축이 정렬된 상태로 고정됩니다.',
  'mate.freedom.cylindrical': '정렬된 커넥터 Z축을 따라 자유 회전 1개와 자유 슬라이드 1개가 허용됩니다. 메이트 커넥터 한계는 지원되지 않습니다. 로봇 모션은 논리 중간 링크와 축 방향 슬라이드 1개, 회전 1개를 사용합니다. 결합 메이트와 폐루프는 지원되지 않습니다.',
  'mate.freedom.universal': '자유 회전 2개: 고정 Z축과 이동 X축이 수직이며 원점이 일치합니다. 메이트 커넥터 한계는 지원되지 않습니다. 로봇 모션은 논리 중간 링크와 회전축 2개를 사용합니다. 결합 메이트와 폐루프는 지원되지 않습니다.',
  'mate.freedom.ball': '자유 회전 3개: 커넥터 원점만 일치합니다.',
  'mate.freedom.lock': '잠금 시점 위치 그대로 {part}와 함께 한 덩어리로 움직입니다.',
  'mate.summary.free': '자유',
  'mate.hand.left': '왼나사',
  'mate.hand.right': '오른나사',
};

export type StudioMessageKey =
  | keyof typeof enJson
  | keyof typeof RECOVERY_RETURN_EN
  | keyof typeof EN_EXTRA_MESSAGES;
export type StudioI18nKey = StudioMessageKey;

const EN_MESSAGES: Record<StudioMessageKey, string> = {
  ...enJson,
  ...RECOVERY_RETURN_EN,
  ...EN_EXTRA_MESSAGES,
};
const KO_MESSAGE_OVERRIDES: Partial<Record<StudioMessageKey, string>> = {
  'viewport.pickAll': '필터: 전체',
  'measure.pickHintChangeFilter': ' 면·모서리·정점을 모두 선택하려면 선택 필터를 \'전체\'로 바꾸세요.',
};

const KO_MESSAGES: Record<StudioMessageKey, string> = {
  ...koJson,
  ...RECOVERY_RETURN_KO,
  ...KO_EXTRA_MESSAGES,
  ...KO_MESSAGE_OVERRIDES,
};

export const STUDIO_I18N_DICTIONARY: Record<StudioLocale, Record<StudioMessageKey, string>> = Object.freeze({
  en: EN_MESSAGES,
  ko: KO_MESSAGES,
});

export const STUDIO_LOCALE_STORAGE_KEY = 'barocss.studio.locale.v1';

const localeListeners = new Set<(locale: StudioLocale) => void>();

export function isMacRuntimePlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const plat = (navigator as { userAgentData?: { platform?: string }; platform?: string }).userAgentData?.platform
    ?? navigator.platform
    ?? navigator.userAgent
    ?? '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

/**
 * Replaces macOS modifier glyphs (`⌘`, `⌥`, `⇧`, `⌃`, `↵`, `⌫`) with crisp ASCII key labels
 * on Linux / Windows so fonts without Apple-glyph coverage never show tofu (`⊠`) (#538).
 */
export function adaptShortcutGlyphsForPlatform(text: string, isMac: boolean = isMacRuntimePlatform()): string {
  if (isMac || !/[⌘⌥⇧⌃↵⌫]/.test(text)) return text;
  return text
    .replace(/⇧⌘([A-Za-z0-9])/g, 'Ctrl+Shift+$1')
    .replace(/⌥⌘([A-Za-z0-9])/g, 'Ctrl+Alt+$1')
    .replace(/⌥\+⌘\+/g, 'Ctrl+Alt+')
    .replace(/⌘↵/g, 'Ctrl+Enter')
    .replace(/⇧⌫/g, 'Shift+Del')
    .replace(/⌘([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌥([A-Za-z0-9])/g, 'Alt+$1')
    .replace(/⇧([A-Za-z0-9])/g, 'Shift+$1')
    .replace(/⌃([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌘/g, 'Ctrl')
    .replace(/⌥/g, 'Alt')
    .replace(/⇧/g, 'Shift')
    .replace(/⌃/g, 'Ctrl')
    .replace(/↵/g, 'Enter')
    .replace(/⌫/g, 'Del');
}

/**
 * Resolves Korean postposition templates (`을(를)`, `이(가)`, `은(는)`, `과(와)`)
 * using the final Hangul syllable's jongseong (받침) before the particle (skipping quotes/brackets).
 */
export function resolveKoreanPostpositions(text: string): string {
  if (!/(?:을\(를\)|이\(가\)|은\(는\)|과\(와\))/.test(text)) return text;
  return text.replace(/(을\(를\)|이\(가\)|은\(는\)|과\(와\))/g, (match, _p1, offset: number) => {
    let idx = offset - 1;
    while (idx >= 0 && /[\s"'”’)\]}»›]/.test(text[idx]!)) idx--;
    let hasBatchim = false;
    if (idx >= 0) {
      const ch = text[idx]!;
      const code = ch.charCodeAt(0);
      if (code >= 0xac00 && code <= 0xd7a3) {
        hasBatchim = (code - 0xac00) % 28 !== 0;
      } else if (/[0-9]/.test(ch)) {
        hasBatchim = /[013678]/.test(ch);
      } else if (/[lmnrLMNR]/.test(ch)) {
        hasBatchim = true;
      }
    }
    if (match === '을(를)') return hasBatchim ? '을' : '를';
    if (match === '이(가)') return hasBatchim ? '이' : '가';
    if (match === '은(는)') return hasBatchim ? '은' : '는';
    return hasBatchim ? '과' : '와';
  });
}

export function t(
  locale: StudioLocale,
  key: StudioMessageKey,
  params?: Record<string, string | number>,
): string {
  const dict = STUDIO_I18N_DICTIONARY[locale] ?? STUDIO_I18N_DICTIONARY.en;
  let template = dict[key] ?? STUDIO_I18N_DICTIONARY.en[key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
    }
  }
  const resolved = locale === 'ko' ? resolveKoreanPostpositions(template) : template;
  return adaptShortcutGlyphsForPlatform(resolved);
}

const DIAGNOSTIC_CODE_MAP: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  NON_MANIFOLD: 'diag.nonManifold',
  SELF_INTERSECTION: 'diag.selfIntersection',
  ZERO_THICKNESS: 'diag.zeroThickness',
  OPEN_PROFILE: 'diag.openProfile',
  OVER_CONSTRAINED: 'diag.overConstrained',
  UNDER_CONSTRAINED: 'diag.underConstrained',
  FILLET_RADIUS_TOO_LARGE: 'diag.filletRadiusTooLarge',
  SHELL_FAILED: 'diag.shellFailed',
  BOOLEAN_FAILED: 'diag.booleanFailed',
  MATE_CONFLICT: 'diag.mateConflict',
  MISSING_REFERENCE: 'diag.missingReference',
  REBUILD_FAILED: 'diag.rebuildFailed',
});

export function formatKernelDiagnostic(
  locale: StudioLocale,
  code: string,
  params?: Record<string, string | number>,
  fallbackMessage?: string,
): string {
  const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const key = DIAGNOSTIC_CODE_MAP[normalized];
  if (key) {
    return t(locale, key, params);
  }
  if (fallbackMessage) return fallbackMessage;
  return t(locale, 'diag.rebuildFailed', { detail: code });
}

export interface I18nParityReport {
  readonly baseLocale: StudioLocale;
  readonly targetLocale: StudioLocale;
  readonly missingInTarget: readonly string[];
  readonly extraInTarget: readonly string[];
  readonly emptyInTarget: readonly string[];
  readonly ok: boolean;
}

export function findMissingI18nKeys(
  baseLocale: StudioLocale = 'en',
  targetLocale: StudioLocale = 'ko',
): I18nParityReport {
  const baseDict = STUDIO_I18N_DICTIONARY[baseLocale];
  const targetDict = STUDIO_I18N_DICTIONARY[targetLocale];
  const baseKeys = Object.keys(baseDict);
  const targetKeys = Object.keys(targetDict);
  const baseSet = new Set(baseKeys);
  const targetSet = new Set(targetKeys);

  const missingInTarget = baseKeys.filter((k) => !targetSet.has(k));
  const extraInTarget = targetKeys.filter((k) => !baseSet.has(k));
  const emptyInTarget = targetKeys.filter(
    (k) => String((targetDict as Record<string, string>)[k] ?? '').trim().length === 0,
  );

  return {
    baseLocale,
    targetLocale,
    missingInTarget,
    extraInTarget,
    emptyInTarget,
    ok: missingInTarget.length === 0 && extraInTarget.length === 0 && emptyInTarget.length === 0,
  };
}

let memoryStudioLocale: StudioLocale | null = null;

/**
 * Detects the preferred Studio locale from `navigator.languages` / `navigator.language`.
 * Respects preference order: first matching `ko*` or `en*` wins; defaults to `'en'`.
 */
export function detectBrowserStudioLocale(
  nav: { readonly language?: string; readonly languages?: readonly string[] } | undefined =
    typeof navigator !== 'undefined' ? navigator : undefined,
): StudioLocale {
  if (!nav) return 'en';
  const candidates: string[] = [];
  if (Array.isArray(nav.languages)) {
    for (const lang of nav.languages) {
      if (typeof lang === 'string' && lang.trim()) candidates.push(lang.trim());
    }
  }
  if (typeof nav.language === 'string' && nav.language.trim()) {
    candidates.push(nav.language.trim());
  }
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    if (lower === 'ko' || lower.startsWith('ko-') || lower.startsWith('ko_')) {
      return 'ko';
    }
    if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) {
      return 'en';
    }
  }
  return 'en';
}

export function resetStudioLocaleMemoryForTests(): void {
  memoryStudioLocale = null;
}

export function loadStudioLocale(): StudioLocale {
  if (typeof window === 'undefined' || !window.localStorage) {
    return memoryStudioLocale ?? 'en';
  }
  try {
    const saved = window.localStorage.getItem(STUDIO_LOCALE_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en') {
      memoryStudioLocale = saved;
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (memoryStudioLocale !== null) {
    return memoryStudioLocale;
  }
  const nav = window.navigator ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  return detectBrowserStudioLocale(nav);
}

export function saveStudioLocale(locale: StudioLocale): void {
  memoryStudioLocale = locale;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STUDIO_LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of localeListeners) {
    listener(locale);
  }
}

export function subscribeStudioLocale(listener: (locale: StudioLocale) => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}

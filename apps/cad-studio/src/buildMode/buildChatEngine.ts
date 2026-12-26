import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { getOrEvaluateStudioDoc } from './barocadRuntimeWiring';
import { nema17BracketDoc, sensorEnclosureDoc } from '../app/quickstartTemplates';
import { tryApplyIncrementalDocModification } from '../chat/localParametricTransport';
import {
  applyBuildLookPreset,
  applyPinRefinementToRender,
  buildLookVariantCards,
  buildRenderCritiqueItems,
  type PinRefinementKind,
} from './buildLookPresets';
import type {
  BuildLookPreset,
  BuildPin,
  BuildRunResult,
  BuildSpecDiff,
  BuildTranslateFn,
} from './buildModeTypes';
import {
  computeBuildPlateSummary,
  computeBuildVerificationPills,
  computeStabilitySummary,
  createParametricBoxDoc,
  createParametricCylinderDoc,
  createPhoneStandDoc,
} from './buildTelemetry';

export {
  computeBuildPlateSummary,
  computeBuildVerificationPills,
  computeStabilitySummary,
  createPhoneStandDoc,
};

export interface BuildChatEngineInput {
  readonly prompt: string;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly render: RenderSettings;
  readonly activePin?: BuildPin | null;
  readonly t: BuildTranslateFn;
}

function makeMsgId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseThreeDimensions(prompt: string): [number, number, number] | null {
  const match = prompt.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || a <= 0 || b <= 0 || c <= 0) {
    return null;
  }
  return [a, b, c];
}

function parseSingleNumber(prompt: string): number | null {
  const match = prompt.match(/(\d+(?:\.\d+)?)\s*(?:mm|cm)?/i);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function detectLookPresetIntent(lower: string): { preset: BuildLookPreset; materialId?: string } | null {
  if (/(brushed\s*al|브러시드\s*알루미늄|알루미늄)/i.test(lower)) {
    return { preset: 'dark-rim', materialId: 'brushed-aluminum' };
  }
  if (/(studio\s*white|스튜디오\s*화이트|화이트\s*스튜디오|밝은\s*배경)/i.test(lower)) {
    return { preset: 'studio-white' };
  }
  if (/(matte\s*black|매트\s*블랙|블랙\s*아노다이징|무광\s*블랙)/i.test(lower)) {
    return { preset: 'matte-black', materialId: 'black-anodized' };
  }
  if (/(cad\s*clay|클레이|점토)/i.test(lower)) {
    return { preset: 'cad-clay' };
  }
  if (/(dark\s*rim|다크\s*림|다크\s*스튜디오)/i.test(lower)) {
    return { preset: 'dark-rim' };
  }
  return null;
}

function detectPinRefinementIntent(lower: string): PinRefinementKind | null {
  if (/(too\s*bright|glare|harsh|너무\s*쨍|눈부|밝아|하이라이트\s*줄)/i.test(lower)) return 'reduce-glare';
  if (/(softer\s*rim|soft\s*rim|부드럽|림\s*약하게|소프트)/i.test(lower)) return 'softer-rim';
  if (/(warmer|warm\s*light|따뜻|웜톤)/i.test(lower)) return 'warmer-key';
  if (/(darker|moodier|어둡게|어두운)/i.test(lower)) return 'darker-mood';
  if (/(brushed|metal|메탈|금속)/i.test(lower)) return 'brushed-metal';
  return null;
}

function tryResizeDoc(doc: StudioDoc, prompt: string): { nextDoc: StudioDoc; diffs: BuildSpecDiff[]; dimsLabel: string } | null {
  const dims = parseThreeDimensions(prompt);
  const single = parseSingleNumber(prompt);
  const params = { ...doc.parameters };
  const diffs: BuildSpecDiff[] = [];

  if (dims) {
    const [w, d, h] = dims;
    const keys = Object.keys(params);
    if (keys.length >= 3) {
      const k0 = keys.find(k => /width|w$/i.test(k)) ?? keys[0];
      const k1 = keys.find(k => /depth|length|d$/i.test(k) && k !== k0) ?? keys[1];
      const k2 = keys.find(k => /height|thick|h$/i.test(k) && k !== k0 && k !== k1) ?? keys[2];
      diffs.push(
        { param: k0, from: String(params[k0]), to: String(w), unit: 'mm' },
        { param: k1, from: String(params[k1]), to: String(d), unit: 'mm' },
        { param: k2, from: String(params[k2]), to: String(h), unit: 'mm' },
      );
      params[k0] = w;
      params[k1] = d;
      params[k2] = h;
      return { nextDoc: { ...doc, parameters: params }, diffs, dimsLabel: `${w}×${d}×${h} mm` };
    }
    return {
      nextDoc: createParametricBoxDoc(w, d, h),
      diffs: [{ param: 'size', from: 'prev', to: `${w}×${d}×${h}`, unit: 'mm' }],
      dimsLabel: `${w}×${d}×${h} mm`,
    };
  }

  if (single !== null) {
    const lower = prompt.toLowerCase();
    const targetKey = Object.keys(params).find(k => {
      if (/(height|높이|두께|thick)/i.test(lower)) return /height|thick/i.test(k);
      if (/(width|너비|가로)/i.test(lower)) return /width/i.test(k);
      if (/(depth|깊이|세로)/i.test(lower)) return /depth|length/i.test(k);
      return false;
    }) ?? Object.keys(params)[0];

    if (targetKey) {
      diffs.push({ param: targetKey, from: String(params[targetKey]), to: String(single), unit: 'mm' });
      params[targetKey] = single;
      return { nextDoc: { ...doc, parameters: params }, diffs, dimsLabel: `${targetKey} = ${single} mm` };
    }
  }
  return null;
}

/**
 * Deterministic, zero-API-key hybrid EN/KO intent engine for BaroCSS 3D Build mode.
 */
export function runBuildChatPrompt(input: BuildChatEngineInput): BuildRunResult {
  const { prompt, doc, bodies, render, activePin, t } = input;
  const trimmed = prompt.trim();
  const lower = trimmed.toLowerCase();
  const now = Date.now();

  if (/(export\s*3mf|3mf\s*내보내기|3mf\s*저장)/i.test(lower)) {
    return {
      nextTab: 'build',
      triggerAction: 'export-3mf',
      assistantMessage: { id: makeMsgId('msg'), role: 'assistant', text: t('buildMode.reply.exportTriggered', { format: '3MF' }), timestamp: now },
    };
  }
  if (/(export\s*step|step\s*내보내기|step\s*저장|step\s*\/\s*3mf)/i.test(lower)) {
    return {
      nextTab: 'build',
      triggerAction: 'export-step',
      assistantMessage: { id: makeMsgId('msg'), role: 'assistant', text: t('buildMode.reply.exportTriggered', { format: 'STEP' }), timestamp: now },
    };
  }
  if (/(export\s*stl|stl\s*내보내기|stl\s*저장)/i.test(lower)) {
    return {
      nextTab: 'build',
      triggerAction: 'export-stl',
      assistantMessage: { id: makeMsgId('msg'), role: 'assistant', text: t('buildMode.reply.exportTriggered', { format: 'STL' }), timestamp: now },
    };
  }
  if (/(export\s*dxf|dxf\s*내보내기|dxf\s*저장)/i.test(lower)) {
    return {
      nextTab: 'build',
      triggerAction: 'export-dxf',
      assistantMessage: { id: makeMsgId('msg'), role: 'assistant', text: t('buildMode.reply.exportTriggered', { format: 'DXF' }), timestamp: now },
    };
  }

  if (/(test\s*physics|physics|gravity|stability|drop\s*test|drop\s*settle|물리|중력|안정성|낙하)/i.test(lower)) {
    return {
      nextTab: 'try',
      triggerAction: 'play-gravity',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.switchedTry'),
        verificationPills: computeBuildVerificationPills(bodies, t),
        timestamp: now,
      },
    };
  }
  if (/(stress\s*test|fea|응력|강도|구조\s*해석)/i.test(lower)) {
    return {
      nextTab: 'stress',
      triggerAction: 'run-fea',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.switchedStress'),
        verificationPills: computeBuildVerificationPills(bodies, t),
        timestamp: now,
      },
    };
  }
  if (/(build\s*plate|3d\s*print|빌드\s*플레이트|출력\s*준비|프린트)/i.test(lower)) {
    return {
      nextTab: 'build',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.switchedBuild'),
        verificationPills: computeBuildVerificationPills(bodies, t),
        timestamp: now,
      },
    };
  }

  if (/(3\s*variant|3\s*look|3가지|룩\s*시안|분위기|explore\s*look|시안\s*보여)/i.test(lower)) {
    const variants = buildLookVariantCards(t);
    return {
      nextTab: 'view',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.variantsReady'),
        variants,
        activeVariantId: variants[0].id,
        timestamp: now,
      },
    };
  }

  if (/(check\s*render|critique|렌더\s*점검|조명\s*점검|품질\s*점검)/i.test(lower)) {
    return {
      nextTab: 'view',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.critiqueReady'),
        critiqueItems: buildRenderCritiqueItems(render, t),
        critiqueApplied: false,
        timestamp: now,
      },
    };
  }

  const lookIntent = !activePin ? detectLookPresetIntent(lower) : null;
  if (lookIntent) {
    const { nextRender, diffs } = applyBuildLookPreset(render, lookIntent.preset, lookIntent.materialId);
    const lookLabelKey =
      lookIntent.preset === 'dark-rim'
        ? 'buildMode.look.darkRim'
        : lookIntent.preset === 'studio-white'
          ? 'buildMode.look.studioWhite'
          : lookIntent.preset === 'matte-black'
            ? 'buildMode.look.matteBlack'
            : 'buildMode.look.cadClay';
    return {
      nextTab: 'view',
      nextRender,
      nextLookPreset: lookIntent.preset,
      captureBeforeSnapshot: true,
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.lookApplied', { look: t(lookLabelKey) }),
        specDiffs: diffs,
        timestamp: now,
      },
    };
  }

  const pinKind = detectPinRefinementIntent(lower);
  if (pinKind) {
    const { nextRender, diffs } = applyPinRefinementToRender(render, pinKind);
    return {
      nextTab: 'view',
      nextRender,
      captureBeforeSnapshot: true,
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: activePin
          ? t('buildMode.reply.pinRefined', { number: activePin.number })
          : t('buildMode.reply.lookApplied', { look: pinKind }),
        specDiffs: diffs,
        timestamp: now,
      },
    };
  }

  if (/(fillet|chamfer|hole|shell|필렛|둥글게|모따기|구멍|홀|쉘|속비우)/i.test(lower)) {
    const mod = tryApplyIncrementalDocModification(doc, bodies, trimmed);
    if (mod) {
      const evaluated = getOrEvaluateStudioDoc(mod.doc);
      const nextBodies = evaluated.ok ? evaluated.bodies : bodies;
      return {
        nextDoc: mod.doc,
        assistantMessage: {
          id: makeMsgId('msg'),
          role: 'assistant',
          text: t('buildMode.reply.modifiedPart', { op: mod.kind, value: mod.valueMm }),
          verificationPills: computeBuildVerificationPills(nextBodies, t),
          specDiffs: [{ param: mod.kind, from: '0', to: String(mod.valueMm), unit: 'mm' }],
          timestamp: now,
        },
      };
    }
    return {
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.modifyFailed', { op: trimmed }),
        timestamp: now,
      },
    };
  }

  if (/(resize|scale|크기|높이|너비|두께|줄여|키워)/i.test(lower) && doc.nodes.length > 0) {
    const resized = tryResizeDoc(doc, trimmed);
    if (resized) {
      const evaluated = getOrEvaluateStudioDoc(resized.nextDoc);
      const nextBodies = evaluated.ok ? evaluated.bodies : bodies;
      return {
        nextDoc: resized.nextDoc,
        assistantMessage: {
          id: makeMsgId('msg'),
          role: 'assistant',
          text: t('buildMode.reply.resizedPart', { dims: resized.dimsLabel }),
          verificationPills: computeBuildVerificationPills(nextBodies, t),
          specDiffs: resized.diffs,
          timestamp: now,
        },
      };
    }
  }

  let createdDoc: StudioDoc | null = null;
  let partName = '';
  if (/(phone\s*stand|스마트폰\s*거치대|폰\s*거치대|거치대)/i.test(lower)) {
    createdDoc = createPhoneStandDoc();
    partName = t('buildMode.part.phoneStand');
  } else if (/(bracket|nema|브래킷|마운트|모터)/i.test(lower)) {
    createdDoc = nema17BracketDoc();
    partName = t('buildMode.part.bracket');
  } else if (/(enclosure|housing|case|케이스|하우징|인클로저)/i.test(lower)) {
    createdDoc = sensorEnclosureDoc();
    partName = t('buildMode.part.enclosure');
  } else if (/(cylinder|원기둥|실린더|기둥)/i.test(lower)) {
    const num = parseSingleNumber(trimmed) ?? 40;
    createdDoc = createParametricCylinderDoc(num, Math.round(num * 1.25));
    partName = t('buildMode.part.cylinder');
  } else if (/(box|cube|block|상자|박스|블록|육면체)/i.test(lower)) {
    const dims = parseThreeDimensions(trimmed) ?? [60, 45, 24];
    createdDoc = createParametricBoxDoc(dims[0], dims[1], dims[2]);
    partName = t('buildMode.part.box');
  }

  if (createdDoc) {
    const evaluated = getOrEvaluateStudioDoc(createdDoc);
    const nextBodies = evaluated.ok ? evaluated.bodies : [];
    return {
      nextDoc: createdDoc,
      nextTab: 'view',
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.createdPart', { name: partName }),
        verificationPills: computeBuildVerificationPills(nextBodies, t),
        timestamp: now,
      },
    };
  }

  if (activePin) {
    const { nextRender, diffs } = applyPinRefinementToRender(render, 'softer-rim');
    return {
      nextTab: 'view',
      nextRender,
      captureBeforeSnapshot: true,
      assistantMessage: {
        id: makeMsgId('msg'),
        role: 'assistant',
        text: t('buildMode.reply.pinRefined', { number: activePin.number }),
        specDiffs: diffs,
        timestamp: now,
      },
    };
  }

  return {
    assistantMessage: {
      id: makeMsgId('msg'),
      role: 'assistant',
      text: t('buildMode.reply.fallback'),
      timestamp: now,
    },
  };
}

import { describe, expect, it } from 'vitest';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { countDocumentSolids } from '../src/files/exportToastFormat';
import { commandBuildFailure } from '../src/state/commandBuildFailure';
import { isPositiveDimensionParameter, validateDirectParameterValue } from '../src/ui/quickParamHelpers';

describe('Studio Batch #7 regressions (#664, #666, #671)', () => {
  describe('#664 accurate solid count in save toast when baseBodies cache is empty or assembly instances exist', () => {
    it('falls back to doc.outputs and evaluated instanceBodies so save toast never reports 0 solids', () => {
      const assemblyDoc = {
        nodes: [],
        outputs: {},
        instances: [
          { id: 'i1', doc: { nodes: [{}], outputs: { b0: { node: 0, side: 'solid' } } } },
          { id: 'i2', doc: { nodes: [{}], outputs: { b0: { node: 0, side: 'solid' } } } },
        ],
      } as unknown as StudioDoc;

      const instanceBodies = new Map<string, { readonly bodies: readonly unknown[] }>([
        ['i1', { bodies: [{}, {}, {}, {}, {}] }],
        ['i2', { bodies: [{}, {}, {}, {}, {}] }],
      ]);

      expect(countDocumentSolids(assemblyDoc, [], instanceBodies)).toBe(10);

      const partDocWithOutputs = {
        nodes: [{}],
        outputs: { b0: { node: 0, side: 'solid' }, b1: { node: 1, side: 'solid' } },
      } as unknown as StudioDoc;
      expect(countDocumentSolids(partDocWithOutputs, [], undefined)).toBe(2);
    });
  });

  describe('#666 sanitize raw BOOLEAN_REFUSED kernel error on hollow command', () => {
    it('returns a clear user-facing error instead of raw BOOLEAN_REFUSED text', () => {
      const err = Object.assign(new Error('[BOOLEAN_REFUSED] inner shell intersects outer shell'), {
        code: 'BOOLEAN_REFUSED',
      });
      const friendly = commandBuildFailure('hollow', err);
      expect(friendly.title).toBe('Cannot hollow this body');
      expect(friendly.hint).not.toContain('BOOLEAN_REFUSED');
      expect(friendly.title).not.toContain('BOOLEAN_REFUSED');
    });

    it('strips raw BOOLEAN_REFUSED prefix for non-hollow commands too', () => {
      const friendly = commandBuildFailure('combine', new Error('[BOOLEAN_REFUSED] non-manifold intersection'));
      expect(friendly.title).toBe('Boolean operation could not be completed');
      expect(friendly.hint).not.toContain('BOOLEAN_REFUSED');
    });
  });

  describe('#671 reject invalid direct parameter inputs without widening slider range', () => {
    it('identifies positive geometric parameters and rejects -5, 0, and 99999', () => {
      expect(isPositiveDimensionParameter('flange_radius')).toBe(true);
      expect(isPositiveDimensionParameter('wall_thickness')).toBe(true);
      expect(isPositiveDimensionParameter('offset_x')).toBe(false);

      const bounds = { min: 10, max: 120 };
      expect(validateDirectParameterValue('flange_radius', -5, bounds).ok).toBe(false);
      expect(validateDirectParameterValue('flange_radius', 0, bounds).ok).toBe(false);
      expect(validateDirectParameterValue('flange_radius', 99999, bounds).ok).toBe(false);

      const valid = validateDirectParameterValue('flange_radius', 45, bounds);
      expect(valid).toEqual({ ok: true, value: 45 });
    });
  });
});

import { useMemo, useRef, useState } from 'react';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  computeSketchWorldCenter,
  rotateSketchInDoc,
  scaleSketchInDoc,
  translateSketchInDoc,
} from './sketchSpatialTransform';
import { freeSketchProfile } from './freeSketchProfile';
import type { TransformGizmo } from '../viewport/gizmo';
import type { StudioDoc } from '@barocss/cad-model/doc';

export interface SketchSelectionSummary {
  readonly sketches?: readonly number[];
  readonly bodies: readonly unknown[];
  readonly faces: readonly unknown[];
  readonly edges: readonly unknown[];
}

export interface UseAppSketchTransformGizmoOptions<TProfile extends { id: number }> {
  readonly active: boolean;
  readonly sketch: SketchState | null;
  readonly gizmo: TransformGizmo | null;
  readonly routeGizmo: TransformGizmo | null;
  readonly cageInputActive: boolean;
  readonly rendering: boolean;
  readonly drawing: boolean;
  readonly editNode: number | null;
  readonly selection: SketchSelectionSummary;
  readonly doc: StudioDoc;
  readonly shownDoc: StudioDoc;
  readonly profiles: TProfile[];
  readonly canChangeDocument: () => boolean;
  readonly commit: (nextDoc: StudioDoc) => void;
}

export function useAppSketchTransformGizmo<TProfile extends { id: number }>({
  active,
  sketch,
  gizmo,
  routeGizmo,
  cageInputActive,
  rendering,
  drawing,
  editNode,
  selection,
  doc,
  shownDoc,
  profiles,
  canChangeDocument,
  commit,
}: UseAppSketchTransformGizmoOptions<TProfile>) {
  const sketchGizmoBaseRef = useRef<{ readonly doc: StudioDoc; readonly origin: [number, number, number] } | null>(null);
  const [sketchDragPreview, setSketchDragPreview] = useState<{ readonly index: number; readonly doc: StudioDoc } | null>(null);

  const displayedProfiles: TProfile[] = useMemo(() => {
    if (!sketchDragPreview) return profiles;
    const { index, doc: previewDoc } = sketchDragPreview;
    return profiles.map(p => {
      if (p.id !== index) return p;
      const { rings, outerCount, canPickRegion, ringClosed } = freeSketchProfile(previewDoc, index, shownDoc.parameters);
      return { ...p, rings, outerCount, canPickRegion, ringClosed } as TProfile;
    });
  }, [profiles, sketchDragPreview, shownDoc.parameters]);

  const sketchTransformGizmo: TransformGizmo | null = useMemo(() => {
    if (
      active ||
      sketch ||
      gizmo ||
      routeGizmo ||
      cageInputActive ||
      rendering ||
      drawing ||
      editNode !== null ||
      selection.sketches?.length !== 1 ||
      selection.bodies.length > 0 ||
      selection.faces.length > 0 ||
      selection.edges.length > 0
    ) {
      return null;
    }
    const skIdx = selection.sketches[0]!;
    const skNode = doc.nodes[skIdx];
    if (!skNode || skNode.kind !== 'sketch' || skNode.suppressed) return null;
    const origin = sketchGizmoBaseRef.current?.origin ?? computeSketchWorldCenter(doc, skIdx);
    const begin = () => {
      if (!sketchGizmoBaseRef.current) {
        sketchGizmoBaseRef.current = { doc, origin: computeSketchWorldCenter(doc, skIdx) };
      }
      return sketchGizmoBaseRef.current;
    };
    return {
      origin,
      move: [0, 1, 2],
      planes: true,
      turn: [0, 1, 2],
      scale: true,
      cancelOnEscape: true,
      onStart: () => {
        if (!canChangeDocument()) return;
        sketchGizmoBaseRef.current = { doc, origin: computeSketchWorldCenter(doc, skIdx) };
      },
      onCancel: () => {
        sketchGizmoBaseRef.current = null;
        setSketchDragPreview(null);
      },
      onMove: (delta, done) => {
        const base = begin();
        const nextDoc = translateSketchInDoc(base.doc, skIdx, delta);
        if (done) {
          sketchGizmoBaseRef.current = null;
          setSketchDragPreview(null);
          if (nextDoc !== base.doc) commit(nextDoc);
        } else {
          setSketchDragPreview({ index: skIdx, doc: nextDoc });
        }
      },
      onTurn: (axis, degrees, done) => {
        const base = begin();
        const nextDoc = rotateSketchInDoc(base.doc, skIdx, axis, degrees, base.origin);
        if (done) {
          sketchGizmoBaseRef.current = null;
          setSketchDragPreview(null);
          if (nextDoc !== base.doc) commit(nextDoc);
        } else {
          setSketchDragPreview({ index: skIdx, doc: nextDoc });
        }
      },
      onScale: (factor, done) => {
        const base = begin();
        const nextDoc = scaleSketchInDoc(base.doc, skIdx, factor);
        if (done) {
          sketchGizmoBaseRef.current = null;
          setSketchDragPreview(null);
          if (nextDoc !== base.doc) commit(nextDoc);
        } else {
          setSketchDragPreview({ index: skIdx, doc: nextDoc });
        }
      },
    };
  }, [active, sketch, gizmo, routeGizmo, cageInputActive, rendering, drawing, editNode, selection, doc, canChangeDocument, commit]);

  return { displayedProfiles, sketchTransformGizmo };
}

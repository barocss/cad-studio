import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  autoMatchCarveSlots,
  CARVE_SLOT_META,
  reconcileCarveSlots,
  sketchPlaneFromNode,
  type CarveSlotConfig,
  type CarveViewSlotId,
} from './carveSolidModel';
import type { DesignPluginTab } from '../ui/designPluginsModel';
import type { ViewportHandle } from '../viewport/Viewport';
import type { StudioDoc } from '@barocss/cad-model/doc';

export interface UseAppCarveWorkflowOptions {
  readonly doc: StudioDoc;
  readonly sketch: SketchState | null;
  readonly setSketch: (next: SketchState | null) => void;
  readonly routePanelOpen: boolean;
  readonly setRoutePanelOpen: (open: boolean) => void;
  readonly discardRouteRef: RefObject<() => void>;
  readonly dockDocked: boolean;
  readonly setDockCollapsed: (collapsed: boolean) => void;
  readonly setDockSheet: (open: boolean) => void;
  readonly cancel: () => void;
  readonly onClearToast?: () => void;
  readonly setEditNode: (index: number | null) => void;
  readonly editSketch: (nodeIndex: number) => void;
  readonly viewport: RefObject<ViewportHandle | null>;
}

export function useAppCarveWorkflow({
  doc,
  sketch,
  setSketch,
  routePanelOpen,
  setRoutePanelOpen,
  discardRouteRef,
  dockDocked,
  setDockCollapsed,
  setDockSheet,
  cancel,
  onClearToast,
  setEditNode,
  editSketch,
  viewport,
}: UseAppCarveWorkflowOptions) {
  const [carvePanelOpen, setCarvePanelOpen] = useState(false);
  const [tpmsLatticePanelOpen, setTpmsLatticePanelOpen] = useState(false);
  const [designPluginTab, setDesignPluginTab] = useState<DesignPluginTab | null>(null);
  const [carveSlots, setCarveSlots] = useState<CarveSlotConfig>(() => autoMatchCarveSlots(doc));
  const pendingCarveSlotRef = useRef<{ readonly slot: CarveViewSlotId; readonly prevNodeCount: number } | null>(null);
  const prevSketchForCarveRef = useRef<SketchState | null>(sketch);

  // Auto-attach newly finished directional sketch to its pending Carve Solid slot
  useEffect(() => {
    const wasSketching = prevSketchForCarveRef.current !== null;
    prevSketchForCarveRef.current = sketch;
    if (!wasSketching || sketch !== null) return;
    const pending = pendingCarveSlotRef.current;
    if (!pending) return;
    pendingCarveSlotRef.current = null;
    let newSketchIdx: number | null = null;
    for (let i = doc.nodes.length - 1; i >= pending.prevNodeCount; i--) {
      if (doc.nodes[i]?.kind === 'sketch') {
        newSketchIdx = i;
        break;
      }
    }
    if (newSketchIdx !== null) {
      setCarveSlots(prev => {
        if (pending.slot === 'front-xz') return { ...prev, frontSketchIndex: newSketchIdx };
        if (pending.slot === 'side-yz') return { ...prev, sideSketchIndex: newSketchIdx };
        return { ...prev, topSketchIndex: newSketchIdx };
      });
    }
    setCarvePanelOpen(true);
    setDockCollapsed(false);
  }, [doc.nodes, setDockCollapsed, sketch]);

  const handleOpenCarveSolid = useCallback(() => {
    setCarvePanelOpen(open => {
      const next = !open;
      if (next) {
        if (routePanelOpen) {
          discardRouteRef.current?.();
          setRoutePanelOpen(false);
        }
        setTpmsLatticePanelOpen(false);
        setDesignPluginTab(null);
        setCarveSlots(prev => reconcileCarveSlots(doc, prev));
        setDockCollapsed(false);
        if (!dockDocked) setDockSheet(true);
      }
      return next;
    });
  }, [discardRouteRef, doc, dockDocked, routePanelOpen, setDockCollapsed, setDockSheet, setRoutePanelOpen]);

  const handleOpenTpmsLattice = useCallback(() => {
    setTpmsLatticePanelOpen(open => {
      const next = !open;
      if (next) {
        if (routePanelOpen) {
          discardRouteRef.current?.();
          setRoutePanelOpen(false);
        }
        cancel();
        onClearToast?.();
        setEditNode(null);
        setCarvePanelOpen(false);
        setDesignPluginTab(null);
        setDockCollapsed(false);
        if (!dockDocked) setDockSheet(true);
      }
      return next;
    });
  }, [cancel, discardRouteRef, dockDocked, onClearToast, routePanelOpen, setDockCollapsed, setDockSheet, setEditNode, setRoutePanelOpen]);

  const handleOpenDesignPlugin = useCallback(
    (tab: DesignPluginTab) => {
      const next = designPluginTab === tab ? null : tab;
      if (next !== null) {
        if (routePanelOpen) {
          discardRouteRef.current?.();
          setRoutePanelOpen(false);
        }
        cancel();
        setEditNode(null);
        setCarvePanelOpen(false);
        setTpmsLatticePanelOpen(false);
        setDockCollapsed(false);
        if (!dockDocked) setDockSheet(true);
      }
      setDesignPluginTab(next);
    },
    [cancel, designPluginTab, discardRouteRef, dockDocked, routePanelOpen, setDockCollapsed, setDockSheet, setEditNode, setRoutePanelOpen],
  );

  useEffect(() => {
    const onOpenPlugin = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: DesignPluginTab }>).detail?.tab;
      if (tab === 'convergent' || tab === 'mold' || tab === 'vcarve') {
        setDesignPluginTab(tab);
        setCarvePanelOpen(false);
        setTpmsLatticePanelOpen(false);
        setDockCollapsed(false);
        if (!dockDocked) setDockSheet(true);
      }
    };
    const onDomainChanged = (event: Event) => {
      const domain = (event as CustomEvent<{ domain?: string }>).detail?.domain;
      if (domain && domain !== 'mesh') {
        setTpmsLatticePanelOpen(false);
      }
    };
    window.addEventListener('barocss:open-design-plugin', onOpenPlugin);
    window.addEventListener('barocss:design-domain-changed', onDomainChanged);
    return () => {
      window.removeEventListener('barocss:open-design-plugin', onOpenPlugin);
      window.removeEventListener('barocss:design-domain-changed', onDomainChanged);
    };
  }, [dockDocked, setDockCollapsed, setDockSheet]);

  const handleStartCarveSketchOnPlane = useCallback(
    (slot: CarveViewSlotId) => {
      const meta = CARVE_SLOT_META[slot];
      const plane = sketchPlaneFromNode({
        kind: 'sketch',
        profile: 'rectangle',
        min: [0, 0],
        max: [1, 1],
        plane: meta.docPlane,
      });
      pendingCarveSlotRef.current = { slot, prevNodeCount: doc.nodes.length };
      setCarvePanelOpen(false);
      setSketch({
        plane,
        anchor: { kind: meta.anchorKind, offset: 0 },
        tool: 'rectangle',
        shape: null,
        done: [],
        picked: [],
        editDim: null,
      });
      viewport.current?.frameSketch([-55, -40], [55, 55], plane);
    },
    [doc.nodes.length, setSketch, viewport],
  );

  const handleEditCarveSketch = useCallback(
    (nodeIndex: number) => {
      if (doc.nodes[nodeIndex]?.kind !== 'sketch') return;
      setCarvePanelOpen(false);
      editSketch(nodeIndex);
    },
    [doc.nodes, editSketch],
  );

  return {
    carvePanelOpen,
    setCarvePanelOpen,
    tpmsLatticePanelOpen,
    setTpmsLatticePanelOpen,
    designPluginTab,
    setDesignPluginTab,
    carveSlots,
    setCarveSlots,
    handleOpenCarveSolid,
    handleOpenTpmsLattice,
    handleOpenDesignPlugin,
    handleStartCarveSketchOnPlane,
    handleEditCarveSketch,
  };
}

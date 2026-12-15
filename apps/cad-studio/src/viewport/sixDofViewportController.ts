import { isValidOpenAxisUrl, type SixDofPreferences } from './navigationPreferences';
import type { OrbitCamera } from './camera';
import { clampZoomFactorAtSurface } from './viewportPointerInput';
import type { SixDofConnectionState, SixDofRuntimeStatus } from './sixDofStatusStore';

export const HID_USAGE_PAGE_GENERIC_DESKTOP = 0x01;
export const HID_USAGE_MULTI_AXIS_CONTROLLER = 0x08;
export const SIX_DOF_HID_VENDOR_IDS: readonly number[] = Object.freeze([0x046d, 0x256f, 0x3669]);
export const SIX_DOF_RAW_CLAMP = 10_000;
export const SIX_DOF_DEFAULT_FULL_SCALE = 350;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface SixDofMotionVector {
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
}

export interface WebHidCollectionLike {
  readonly usagePage?: number;
  readonly usage?: number;
  readonly inputReports?: readonly unknown[];
}

export interface WebHidInputReportEventLike {
  readonly device: WebHidDeviceLike;
  readonly reportId: number;
  readonly data: DataView;
}

export interface WebHidDeviceLike {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName?: string;
  readonly opened: boolean;
  readonly collections?: readonly WebHidCollectionLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: 'inputreport', listener: (event: WebHidInputReportEventLike) => void): void;
  removeEventListener(type: 'inputreport', listener: (event: WebHidInputReportEventLike) => void): void;
}

export interface WebHidNavigatorLike {
  getDevices(): Promise<readonly WebHidDeviceLike[]>;
  requestDevice?(options: {
    filters: readonly { usagePage?: number; usage?: number; vendorId?: number }[];
  }): Promise<readonly WebHidDeviceLike[]>;
  addEventListener?(type: 'connect' | 'disconnect', listener: (event: { device: WebHidDeviceLike }) => void): void;
  removeEventListener?(type: 'connect' | 'disconnect', listener: (event: { device: WebHidDeviceLike }) => void): void;
}

export interface WebSocketLike {
  readonly readyState?: number;
  addEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (event: unknown) => void): void;
  removeEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (event: unknown) => void): void;
  close(code?: number, reason?: string): void;
}

export interface StudioSixDofRuntimeConfig {
  readonly sixDof: SixDofPreferences;
  readonly keepHorizonLevel: boolean;
  readonly stopZoomAtModel: boolean;
  readonly freeOrbit: boolean;
  readonly viewAngleLock: { readonly yaw: boolean; readonly pitch: boolean; readonly roll: boolean };
}

export interface StudioSixDofHost {
  getCamera(): OrbitCamera;
  getViewportHeight(): number;
  pickCenterSurfaceDistance(): number | null;
  isSketchMode(): boolean;
  isWindowFocused(): boolean;
  onCameraMoved(): void;
}

export interface StudioSixDofControllerOptions {
  readonly host: StudioSixDofHost;
  readonly config: StudioSixDofRuntimeConfig;
  readonly hid?: WebHidNavigatorLike | null;
  readonly createWebSocket?: (url: string) => WebSocketLike;
  readonly onStatusChange?: (status: SixDofRuntimeStatus) => void;
}

export interface StudioSixDofController {
  updateConfig(next: StudioSixDofRuntimeConfig): void;
  applyRawMotion(
    raw: Readonly<Partial<SixDofMotionVector>>,
    options?: { readonly fullScale?: number; readonly transport?: 'webhid' | 'openaxis' },
  ): boolean;
  requestWebHidDevice(): Promise<number>;
  getStatus(): SixDofRuntimeStatus;
  dispose(): Promise<void>;
}

function clampAxis(n: unknown): number {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-SIX_DOF_RAW_CLAMP, Math.min(SIX_DOF_RAW_CLAMP, num));
}

function applyDeadzone(normalized: number, deadzone: number): number {
  const dz = Math.max(0, Math.min(0.45, deadzone));
  const abs = Math.abs(normalized);
  if (abs <= dz) return 0;
  const scaled = (abs - dz) / Math.max(1e-6, 1 - dz);
  return Math.sign(normalized) * scaled;
}

export function isEligibleSixDofHidDevice(device: WebHidDeviceLike | null | undefined): boolean {
  if (!device || typeof device.vendorId !== 'number' || typeof device.productId !== 'number') return false;
  const collections = Array.isArray(device.collections) ? device.collections : [];
  if (collections.some(c => c.usagePage === HID_USAGE_PAGE_GENERIC_DESKTOP && c.usage === HID_USAGE_MULTI_AXIS_CONTROLLER)) {
    return true;
  }
  if (SIX_DOF_HID_VENDOR_IDS.includes(device.vendorId)) {
    return collections.length === 0 || collections.some(c => !c.inputReports || c.inputReports.length > 0);
  }
  return false;
}

export function parseSixDofHidReport(reportId: number, data: DataView): Partial<SixDofMotionVector> | null {
  if (!(data instanceof DataView) || !Number.isInteger(reportId)) return null;
  if (reportId === 1 && data.byteLength >= 12) {
    return {
      tx: clampAxis(data.getInt16(0, true)),
      ty: clampAxis(-data.getInt16(2, true)),
      tz: clampAxis(-data.getInt16(4, true)),
      rx: clampAxis(data.getInt16(6, true)),
      ry: clampAxis(data.getInt16(8, true)),
      rz: clampAxis(data.getInt16(10, true)),
    };
  }
  if (reportId === 1 && data.byteLength >= 6) {
    return {
      tx: clampAxis(data.getInt16(0, true)),
      ty: clampAxis(-data.getInt16(2, true)),
      tz: clampAxis(-data.getInt16(4, true)),
    };
  }
  if (reportId === 2 && data.byteLength >= 6) {
    return {
      rx: clampAxis(data.getInt16(0, true)),
      ry: clampAxis(data.getInt16(2, true)),
      rz: clampAxis(data.getInt16(4, true)),
    };
  }
  return null;
}

export function parseOpenAxisMessage(payload: unknown): SixDofMotionVector | null {
  let obj: unknown = payload;
  if (typeof payload === 'string') {
    if (payload.length > 65_536) return null;
    try {
      obj = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (FORBIDDEN_KEYS.has(key)) return null;
  }
  if (Object.hasOwn(rec, 'axes') && Array.isArray(rec.axes) && rec.axes.length === 6) {
    const a = rec.axes;
    if (!a.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    return {
      tx: clampAxis(a[0]),
      ty: clampAxis(a[1]),
      tz: clampAxis(a[2]),
      rx: clampAxis(a[3]),
      ry: clampAxis(a[4]),
      rz: clampAxis(a[5]),
    };
  }
  if (Object.hasOwn(rec, 'translation') || Object.hasOwn(rec, 'rotation')) {
    const tr = Object.hasOwn(rec, 'translation') ? rec.translation : [0, 0, 0];
    const rt = Object.hasOwn(rec, 'rotation') ? rec.rotation : [0, 0, 0];
    if (!Array.isArray(tr) || tr.length !== 3 || !Array.isArray(rt) || rt.length !== 3) return null;
    if (![...tr, ...rt].every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    return {
      tx: clampAxis(tr[0]),
      ty: clampAxis(tr[1]),
      tz: clampAxis(tr[2]),
      rx: clampAxis(rt[0]),
      ry: clampAxis(rt[1]),
      rz: clampAxis(rt[2]),
    };
  }
  const fields = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz'] as const;
  if (!fields.some(f => Object.hasOwn(rec, f))) return null;
  for (const f of fields) {
    if (Object.hasOwn(rec, f) && (typeof rec[f] !== 'number' || !Number.isFinite(rec[f]))) return null;
  }
  return {
    tx: clampAxis(rec.tx ?? 0),
    ty: clampAxis(rec.ty ?? 0),
    tz: clampAxis(rec.tz ?? 0),
    rx: clampAxis(rec.rx ?? 0),
    ry: clampAxis(rec.ry ?? 0),
    rz: clampAxis(rec.rz ?? 0),
  };
}

/**
 * Live 6-DoF viewport driver for WebHID multi-axis controllers & OpenAxis WebSocket bridges (#3876, #385).
 */
export function createStudioSixDofController(options: StudioSixDofControllerOptions): StudioSixDofController {
  let cfg = options.config;
  let disposed = false;
  let ws: WebSocketLike | null = null;
  let wsUrl: string | null = null;
  let wsState: SixDofConnectionState = 'idle';
  let lastTransport: 'webhid' | 'openaxis' | null = null;

  const hid: WebHidNavigatorLike | null =
    options.hid !== undefined
      ? options.hid
      : typeof navigator !== 'undefined' && 'hid' in navigator
        ? (navigator as unknown as { hid: WebHidNavigatorLike }).hid
        : null;

  const openDevices = new Map<WebHidDeviceLike, (ev: WebHidInputReportEventLike) => void>();

  const computeStatus = (): SixDofRuntimeStatus => {
    const hidCount = openDevices.size;
    const openAxisConnected = wsState === 'connected';
    const deviceCount = hidCount + (openAxisConnected ? 1 : 0);
    const activeTransport: 'webhid' | 'openaxis' | null =
      lastTransport === 'webhid' && hidCount > 0
        ? 'webhid'
        : lastTransport === 'openaxis' && openAxisConnected
          ? 'openaxis'
          : hidCount > 0
            ? 'webhid'
            : openAxisConnected
              ? 'openaxis'
              : null;
    const connectionState: SixDofConnectionState =
      !cfg.sixDof.enabled
        ? 'idle'
        : deviceCount > 0
          ? 'connected'
          : wsState === 'connecting'
            ? 'connecting'
            : wsState === 'error'
              ? 'error'
              : 'idle';
    const firstHid = openDevices.keys().next().value as WebHidDeviceLike | undefined;
    const activeDeviceName =
      activeTransport === 'webhid'
        ? firstHid?.productName || 'WebHID 6-DoF'
        : activeTransport === 'openaxis'
          ? 'OpenAxis'
          : null;
    return {
      active: cfg.sixDof.enabled && !disposed,
      connectionState,
      activeTransport,
      deviceCount,
      activeDeviceName,
    };
  };

  const emitStatus = () => {
    options.onStatusChange?.(computeStatus());
  };

  const applyRawMotion: StudioSixDofController['applyRawMotion'] = (raw, opts) => {
    if (disposed || !cfg.sixDof.enabled) return false;
    if (!options.host.isWindowFocused()) return false;

    const scale = Math.max(1, opts?.fullScale ?? SIX_DOF_DEFAULT_FULL_SCALE);
    const dz = cfg.sixDof.deadzone;
    const tSens = cfg.sixDof.translationSensitivity;
    const rSens = cfg.sixDof.rotationSensitivity;

    const nx = applyDeadzone(clampAxis(raw.tx ?? 0) / scale, dz);
    const ny = applyDeadzone(clampAxis(raw.ty ?? 0) / scale, dz);
    const nz = applyDeadzone(clampAxis(raw.tz ?? 0) / scale, dz);
    const rx = applyDeadzone(clampAxis(raw.rx ?? 0) / scale, dz);
    const ry = applyDeadzone(clampAxis(raw.ry ?? 0) / scale, dz);
    const rz = applyDeadzone(clampAxis(raw.rz ?? 0) / scale, dz);

    if (nx === 0 && ny === 0 && nz === 0 && rx === 0 && ry === 0 && rz === 0) return false;

    const cam = options.host.getCamera();
    const vh = Math.max(1, options.host.getViewportHeight());
    const sketchMode = options.host.isSketchMode();
    let moved = false;

    if (nx !== 0 || ny !== 0) {
      cam.pan(nx * 18 * tSens, ny * 18 * tSens, vh);
      moved = true;
    }

    if (nz !== 0) {
      const zoomSign = cfg.sixDof.invertZoom ? 1 : -1;
      let factor = Math.pow(1.06, nz * zoomSign * tSens);
      if (cfg.stopZoomAtModel && factor < 1 && !sketchMode && !cam.ortho) {
        const surfaceDist = options.host.pickCenterSurfaceDistance();
        factor = clampZoomFactorAtSurface(factor, cam.distance, surfaceDist);
      }
      if (factor !== 1) {
        cam.zoom(factor, 0, 0);
        moved = true;
      }
    }

    if (!sketchMode) {
      const effectiveLock = {
        yaw: cfg.viewAngleLock.yaw,
        pitch: cfg.viewAngleLock.pitch,
        roll: cfg.viewAngleLock.roll || cfg.keepHorizonLevel,
      };
      if (rx !== 0 || ry !== 0) {
        cam.orbit(ry * 16 * rSens, rx * 16 * rSens, {
          freeOrbit: cfg.freeOrbit,
          lock: effectiveLock,
        });
        moved = true;
      }
      if (rz !== 0 && !effectiveLock.roll) {
        cam.rotateRoll(rz * 0.08 * rSens, {
          freeOrbit: cfg.freeOrbit,
          lock: effectiveLock,
        });
        moved = true;
      }
    }

    if (moved) {
      if (opts?.transport) lastTransport = opts.transport;
      options.host.onCameraMoved();
    }
    return moved;
  };

  const attachHidDevice = async (device: WebHidDeviceLike) => {
    if (disposed || openDevices.has(device) || !isEligibleSixDofHidDevice(device)) return;
    try {
      if (!device.opened) await device.open();
      if (disposed) {
        await device.close().catch(() => {});
        return;
      }
      const onReport = (ev: WebHidInputReportEventLike) => {
        const parsed = parseSixDofHidReport(ev.reportId, ev.data);
        if (parsed) applyRawMotion(parsed, { fullScale: SIX_DOF_DEFAULT_FULL_SCALE, transport: 'webhid' });
      };
      device.addEventListener('inputreport', onReport);
      openDevices.set(device, onReport);
      emitStatus();
    } catch {
      // Ignore transient WebHID open failures.
    }
  };

  const detachHidDevice = async (device: WebHidDeviceLike) => {
    const listener = openDevices.get(device);
    if (!listener) return;
    openDevices.delete(device);
    try {
      device.removeEventListener('inputreport', listener);
      if (device.opened) await device.close();
    } catch {
      // Ignore close errors.
    }
    if (lastTransport === 'webhid' && openDevices.size === 0) lastTransport = null;
    emitStatus();
  };

  const onHidConnect = (ev: { device: WebHidDeviceLike }) => {
    if (cfg.sixDof.enabled && cfg.sixDof.transport !== 'openaxis') {
      void attachHidDevice(ev.device);
    }
  };

  const onHidDisconnect = (ev: { device: WebHidDeviceLike }) => {
    void detachHidDevice(ev.device);
  };

  const disconnectOpenAxis = () => {
    if (ws) {
      const target = ws;
      ws = null;
      wsUrl = null;
      try {
        target.close(1000, 'dispose');
      } catch {
        // Ignore close errors.
      }
    }
    wsState = 'idle';
    if (lastTransport === 'openaxis') lastTransport = null;
  };

  const connectOpenAxis = (url: string) => {
    if (disposed || !isValidOpenAxisUrl(url)) return;
    if (ws && wsUrl === url) return;
    disconnectOpenAxis();
    const factory =
      options.createWebSocket ??
      (typeof WebSocket !== 'undefined' ? (u: string) => new WebSocket(u) as unknown as WebSocketLike : null);
    if (!factory) return;
    wsUrl = url;
    wsState = 'connecting';
    emitStatus();
    try {
      const socket = factory(url);
      ws = socket;
      let hadError = false;
      const onOpen = () => {
        if (ws !== socket || disposed) return;
        hadError = false;
        wsState = 'connected';
        emitStatus();
      };
      const onMessage = (ev: unknown) => {
        if (ws !== socket || disposed) return;
        const data = ev && typeof ev === 'object' && 'data' in ev ? (ev as { data: unknown }).data : ev;
        const motion = parseOpenAxisMessage(data);
        if (motion) applyRawMotion(motion, { fullScale: 1, transport: 'openaxis' });
      };
      const onError = () => {
        if (ws !== socket || disposed) return;
        hadError = true;
        wsState = 'error';
        if (lastTransport === 'openaxis') lastTransport = null;
        emitStatus();
      };
      const onClose = () => {
        if (ws !== socket) return;
        ws = null;
        wsUrl = null;
        if (!hadError && wsState !== 'error') {
          wsState = 'idle';
        }
        if (lastTransport === 'openaxis') lastTransport = null;
        emitStatus();
      };
      socket.addEventListener('open', onOpen);
      socket.addEventListener('message', onMessage);
      socket.addEventListener('error', onError);
      socket.addEventListener('close', onClose);
    } catch {
      ws = null;
      wsUrl = null;
      wsState = 'error';
      emitStatus();
    }
  };

  const syncTransports = () => {
    if (disposed || !cfg.sixDof.enabled) {
      disconnectOpenAxis();
      for (const dev of [...openDevices.keys()]) void detachHidDevice(dev);
      emitStatus();
      return;
    }

    const wantHid = cfg.sixDof.transport === 'auto' || cfg.sixDof.transport === 'webhid';
    const wantOpenAxis = cfg.sixDof.transport === 'auto' || cfg.sixDof.transport === 'openaxis';

    if (wantHid && hid) {
      void hid.getDevices().then(devs => {
        if (disposed || !cfg.sixDof.enabled) return;
        for (const dev of devs) void attachHidDevice(dev);
      }).catch(() => {});
    } else {
      for (const dev of [...openDevices.keys()]) void detachHidDevice(dev);
    }

    if (wantOpenAxis && isValidOpenAxisUrl(cfg.sixDof.openAxisUrl)) {
      connectOpenAxis(cfg.sixDof.openAxisUrl);
    } else {
      disconnectOpenAxis();
    }
    emitStatus();
  };

  hid?.addEventListener?.('connect', onHidConnect);
  hid?.addEventListener?.('disconnect', onHidDisconnect);
  syncTransports();

  return {
    updateConfig(next: StudioSixDofRuntimeConfig) {
      cfg = next;
      syncTransports();
    },
    applyRawMotion,
    async requestWebHidDevice() {
      if (disposed || !hid?.requestDevice) return openDevices.size;
      try {
        const picked = await hid.requestDevice({
          filters: [
            { usagePage: HID_USAGE_PAGE_GENERIC_DESKTOP, usage: HID_USAGE_MULTI_AXIS_CONTROLLER },
            ...SIX_DOF_HID_VENDOR_IDS.map(vendorId => ({ vendorId })),
          ],
        });
        for (const dev of picked) await attachHidDevice(dev);
      } catch {
        // User cancelled WebHID device chooser.
      }
      emitStatus();
      return openDevices.size;
    },
    getStatus: computeStatus,
    async dispose() {
      if (disposed) return;
      disposed = true;
      hid?.removeEventListener?.('connect', onHidConnect);
      hid?.removeEventListener?.('disconnect', onHidDisconnect);
      disconnectOpenAxis();
      await Promise.all([...openDevices.keys()].map(dev => detachHidDevice(dev)));
      lastTransport = null;
      emitStatus();
    },
  };
}

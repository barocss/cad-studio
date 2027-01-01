import type { SketchTool } from '@barocss/cad-model/sketch';
import type { ModifyFlyoutItemId } from '../sketch/sketchToolDockModel';

export type SketchShapeFlyoutIconId =
  | Extract<
      SketchTool,
      | 'rectangle'
      | 'circle'
      | 'ellipse'
      | 'arc'
      | 'carc'
      | 'slot'
      | 'polygon'
      | 'spline'
      | 'equation-curve'
      | 'band'
      | 'text'
    >
  | 'pencil'
  | 'trace-image'
  | 'parametric-involute-gear'
  | 'parametric-bolt-circle'
  | 'parametric-keyway-shaft'
  | 'parametric-hex-nut';

export type SketchFlyoutIconId = SketchShapeFlyoutIconId | ModifyFlyoutItemId;

export const SKETCH_SHAPE_FLYOUT_ICON_IDS: readonly SketchShapeFlyoutIconId[] = Object.freeze([
  'rectangle',
  'circle',
  'ellipse',
  'arc',
  'carc',
  'slot',
  'polygon',
  'spline',
  'equation-curve',
  'band',
  'text',
  'pencil',
  'trace-image',
]);

export const SKETCH_MODIFY_FLYOUT_ICON_IDS: readonly ModifyFlyoutItemId[] = Object.freeze([
  'trim',
  'extend',
  'split',
  'fillet',
  'offset',
  'mirror',
  'pattern',
  'project-3d',
  'blend',
  'join',
  'outline-stroke',
  'slice',
  'scale',
  'construction',
  'export-clean-dxf',
  'clear',
]);

/**
 * Crisp 18px bespoke geometric SVG icons for every item in the 2D Sketch Shapes (`도형 ▾`)
 * and Modify (`수정 ▾`) flyout menus (#151 Scope 4).
 *
 * Uses `className="size-[18px] shrink-0"` + `strokeWidth="1.2"` + `currentColor` for razor-sharp
 * contrast in both dark & light themes with zero shrinking inside shadcn `<Button>`.
 */
export function SketchFlyoutIcon({
  id,
  className = '',
}: {
  readonly id: SketchFlyoutIconId;
  readonly className?: string;
}) {
  const svgClass = `size-[18px] shrink-0 ${className}`.trim();

  switch (id) {
    // ── Shapes Flyout ────────────────────────────────────────────────────────
    case 'rectangle':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3.5" y="4.5" width="13" height="11" rx="1.25" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="3.5" cy="4.5" r="1.4" fill="currentColor" />
          <circle cx="16.5" cy="15.5" r="1.4" fill="currentColor" />
        </svg>
      );

    case 'circle':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <circle cx="10" cy="10" r="6.75" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="10" cy="10" r="1.4" fill="currentColor" />
        </svg>
      );

    case 'ellipse':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <ellipse cx="10" cy="10" rx="7.25" ry="4.75" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="10" cy="10" r="1.35" fill="currentColor" />
        </svg>
      );

    case 'arc':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4 15.2A8 8 0 0 1 16 15.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="4" cy="15.2" r="1.5" fill="currentColor" />
          <circle cx="10" cy="7.2" r="1.5" fill="currentColor" />
          <circle cx="16" cy="15.2" r="1.5" fill="currentColor" />
        </svg>
      );

    case 'carc':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M5.2 6.2A7.2 7.2 0 0 1 16.5 14" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M9.5 14L5.2 6.2" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeLinecap="round" opacity="0.7" />
          <path d="M9.5 14H16.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeLinecap="round" opacity="0.7" />
          <circle cx="9.5" cy="14" r="1.6" fill="currentColor" />
        </svg>
      );

    case 'slot':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="2.75" y="6.25" width="14.5" height="7.5" rx="3.75" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="6.5" cy="10" r="1.2" fill="currentColor" />
          <circle cx="13.5" cy="10" r="1.2" fill="currentColor" />
        </svg>
      );

    case 'polygon':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <polygon points="10,3 16.6,7.8 14.1,15.8 5.9,15.8 3.4,7.8" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="10" cy="3" r="1.3" fill="currentColor" />
        </svg>
      );

    case 'spline':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3.5 14.8C5.5 5.5 9.5 5.5 10.5 10C11.5 14.5 14.8 14.5 16.5 5.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="3.5" cy="14.8" r="1.35" fill="currentColor" />
          <circle cx="10.5" cy="10" r="1.35" fill="currentColor" />
          <circle cx="16.5" cy="5.2" r="1.35" fill="currentColor" />
        </svg>
      );

    case 'equation-curve':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3 10H17M10 3V17" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" opacity="0.55" />
          <path d="M3.2 13.5C5.6 5.5 8.4 5.5 10 10C11.6 14.5 14.4 14.5 16.8 6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'band':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4 14.5V8.5A3 3 0 0 1 7 5.5H16" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M7.5 14.5V9.5A1.5 1.5 0 0 1 9 8H16" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M4 14.5H7.5M16 5.5V8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
        </svg>
      );

    case 'text':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4.5 5.25H15.5M10 5.25V15.75M7.25 15.75H12.75" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.5 5.25V7M15.5 5.25V7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'pencil':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path
            d="M13.2 3.8L16.2 6.8L7.4 15.6L3.6 16.4L4.4 12.6L13.2 3.8Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path d="M11.3 5.7L14.3 8.7" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
        </svg>
      );

    case 'trace-image':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="7.5" cy="8" r="1.35" fill="currentColor" />
          <path d="M3.8 14L8.2 10.2L11.2 12.8L13.4 10.6L16.5 14" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    // ── Modify Flyout ────────────────────────────────────────────────────────
    case 'trim':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3.5 15.5L10.2 8.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M12.2 6.8L16 3" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2.2" strokeLinecap="round" opacity="0.65" />
          <path d="M6.5 4.2L14.5 12.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="10.2" cy="8.8" r="1.5" fill="currentColor" />
        </svg>
      );

    case 'extend':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3.5 14.5L9.5 10.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M9.5 10.5L14.8 7" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" strokeLinecap="round" />
          <path d="M16 4V16" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M12.2 6.1L15.1 6.8L14 9.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'split':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3 13.5L7.8 10.7M12.2 8.3L17 5.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="10" cy="9.5" r="2" stroke="currentColor" strokeWidth="1.2" />
          <path d="M10 3.5V5.8M10 13.2V16" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.75" />
        </svg>
      );

    case 'fillet':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4.5 15.5V9.5A5 5 0 0 1 9.5 4.5H15.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M4.5 9.5V4.5H9.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
          <circle cx="9.5" cy="9.5" r="1.4" fill="currentColor" />
        </svg>
      );

    case 'chamfer':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4.5 15.5V10L10 4.5H15.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.5 10V4.5H10" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
        </svg>
      );

    case 'offset':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3" y="3.5" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.2" />
          <rect x="6.5" y="7" width="7" height="6" rx="1" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.8" />
        </svg>
      );

    case 'mirror':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M10 3V17" stroke="currentColor" strokeWidth="1.15" strokeDasharray="2 2" strokeLinecap="round" />
          <polygon points="7.5,5.5 3,14.5 7.5,14.5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="12.5,5.5 17,14.5 12.5,14.5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.75" />
        </svg>
      );

    case 'pattern':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3.5" y="3.5" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.2" />
          <rect x="11.5" y="3.5" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.2" opacity="0.82" />
          <rect x="3.5" y="11.5" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.2" opacity="0.82" />
          <rect x="11.5" y="11.5" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.8" opacity="0.75" />
        </svg>
      );

    case 'project-3d':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <polygon points="10,2.8 16,6 10,9.2 4,6" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.75" />
          <path d="M10 9.6V13.5M8.2 12L10 13.8L11.8 12" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="10,14 16,16.5 10,18.5 4,16.5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );

    case 'blend':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <circle cx="5.8" cy="10" r="3.6" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.8" opacity="0.7" />
          <circle cx="14.6" cy="10" r="2.2" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.8" opacity="0.7" />
          <path d="M5.8 6.4L14.6 7.8M5.8 13.6L14.6 12.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M5.8 6.4A3.6 3.6 0 1 0 5.8 13.6M14.6 12.2A2.2 2.2 0 0 0 14.6 7.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'join':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M3.5 14.5L9.2 10M10.8 10L16.5 5.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="10" cy="10" r="2.3" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="3.5" cy="14.5" r="1.2" fill="currentColor" />
          <circle cx="16.5" cy="5.5" r="1.2" fill="currentColor" />
        </svg>
      );

    case 'outline-stroke':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path
            d="M4.5 13.5C4.5 9.5 7.5 6.5 11.5 6.5H15.5V10.5H11.5C9.8 10.5 8.5 11.8 8.5 13.5V15.5H4.5V13.5Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'slice':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4 13.5V5A1 1 0 0 1 5 4H13.5L4 13.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M16 6.5V15A1 1 0 0 1 15 16H6.5L16 6.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M3 17L17 3" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeLinecap="round" opacity="0.7" />
        </svg>
      );

    case 'scale':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3.5" y="9.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.2" />
          <path d="M11 4H16V9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 4L10.5 9.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'construction':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 2.5" />
          <path d="M3.5 10H16.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.5 2.5" strokeLinecap="round" opacity="0.75" />
        </svg>
      );

    case 'export-clean-dxf':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M10 3.5V12.5M6.8 9.5L10 12.8L13.2 9.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 14.5V16A1 1 0 0 0 5 17H15A1 1 0 0 0 16 16V14.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case 'clear':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M4.5 6H15.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M7.5 6V4.5A1 1 0 0 1 8.5 3.5H11.5A1 1 0 0 1 12.5 4.5V6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M6 6L6.8 15.5A1.2 1.2 0 0 0 8 16.5H12A1.2 1.2 0 0 0 13.2 15.5L14 6" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M8.75 9V13.5M11.25 9V13.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
        </svg>
      );

    case 'parametric-involute-gear':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <circle cx="10" cy="10" r="2.75" stroke="currentColor" strokeWidth="1.2" />
          <path d="M9 2.75H11L11.5 4.6A5.6 5.6 0 0 1 13.1 5.25L14.7 4.25L16.1 5.65L15.1 7.25A5.6 5.6 0 0 1 15.75 8.85L17.5 9.35V11.35L15.75 11.85A5.6 5.6 0 0 1 15.1 13.45L16.1 15.05L14.7 16.45L13.1 15.45A5.6 5.6 0 0 1 11.5 16.1L11 17.85H9L8.5 16.1A5.6 5.6 0 0 1 6.9 15.45L5.3 16.45L3.9 15.05L4.9 13.45A5.6 5.6 0 0 1 4.25 11.85L2.5 11.35V9.35L4.25 8.85A5.6 5.6 0 0 1 4.9 7.25L3.9 5.65L5.3 4.25L6.9 5.25A5.6 5.6 0 0 1 8.5 4.6L9 2.75Z" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
        </svg>
      );

    case 'parametric-bolt-circle':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <circle cx="10" cy="10" r="6.75" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2.2 2" opacity="0.7" />
          <circle cx="10" cy="10" r="2.25" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="10" cy="3.25" r="1.35" fill="currentColor" />
          <circle cx="15.85" cy="6.62" r="1.35" fill="currentColor" />
          <circle cx="15.85" cy="13.38" r="1.35" fill="currentColor" />
          <circle cx="10" cy="16.75" r="1.35" fill="currentColor" />
          <circle cx="4.15" cy="13.38" r="1.35" fill="currentColor" />
          <circle cx="4.15" cy="6.62" r="1.35" fill="currentColor" />
        </svg>
      );

    case 'parametric-keyway-shaft':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <path d="M8 3.6V6.2H12V3.6A6.75 6.75 0 1 1 8 3.6Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );

    case 'parametric-hex-nut':
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <polygon points="10,2.75 16.3,6.38 16.3,13.62 10,17.25 3.7,13.62 3.7,6.38" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="10" cy="10" r="3.2" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={svgClass} data-sketch-flyout-icon={id}>
          <circle cx="10" cy="10" r="6" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
  }
}

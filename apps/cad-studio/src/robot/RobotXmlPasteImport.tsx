import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface RobotXmlPasteImportProps {
  /** Routes the pasted XML text as a synthetic `.urdf` / `.mjcf` file through Studio's importer (`importedFile.ts`). */
  readonly onImportFile: (file: File) => void | Promise<boolean | void>;
}

/** Pure classifier validating raw pasted URDF / MuJoCo MJCF XML before calling Studio's importer (#1719). */
export function classifyPastedRobotXml(raw: string):
  | { readonly ok: true; readonly kind: 'urdf' | 'mjcf'; readonly fileName: string; readonly xml: string }
  | { readonly ok: false; readonly reason: 'empty' | 'unknown' } {
  const xml = raw.trim();
  if (!xml) return { ok: false, reason: 'empty' };
  if (/<\s*mujoco\b/i.test(xml)) {
    return { ok: true, kind: 'mjcf', fileName: 'pasted-robot.mjcf', xml };
  }
  if (/<\s*robot\b/i.test(xml)) {
    return { ok: true, kind: 'urdf', fileName: 'pasted-robot.urdf', xml };
  }
  return { ok: false, reason: 'unknown' };
}

/**
 * Collapsible URDF / MJCF XML text-paste importer matching Studio's inline `.kicad_pcb` workflow (#1719).
 * Uses shadcn `<Textarea>` and `<Button>` so `check:ui` stays at 0 raw elements.
 */
export function RobotXmlPasteImport({ onImportFile }: RobotXmlPasteImportProps) {
  const t = useStudioT();
  const [open, setOpen] = useState(false);
  const [xmlText, setXmlText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const classified = classifyPastedRobotXml(xmlText);
    if (!classified.ok) {
      setError(
        classified.reason === 'empty'
          ? t('robot.pasteXml.errorEmpty')
          : t('robot.pasteXml.errorFormat'),
      );
      return;
    }
    setError(null);
    const file = new File([classified.xml], classified.fileName, { type: 'application/xml' });
    void onImportFile(file);
    setXmlText('');
    setOpen(false);
  };

  return (
    <div
      className="mt-1 border-t border-[var(--line-soft)] pt-1 text-[11px]"
      data-robot-section="xml-paste"
      onKeyDown={e => e.stopPropagation()}
      onKeyUp={e => e.stopPropagation()}
    >
      <div className="kv">
        <span className="font-medium text-[var(--fg)]">{t('robot.pasteXml.heading')}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={open}
          data-robot-xml-paste-toggle="true"
          onClick={() => {
            setOpen(v => !v);
            setError(null);
          }}
        >
          {open ? t('jointsPanel.hide') : t('robot.pasteXml.open')}
        </Button>
      </div>
      {open && (
        <div className="mt-1 space-y-1.5 rounded border border-border/70 bg-secondary/20 p-2">
          <Textarea
            value={xmlText}
            onChange={e => {
              setXmlText(e.target.value);
              if (error) setError(null);
            }}
            placeholder={t('robot.pasteXml.placeholder')}
            rows={5}
            aria-label={t('robot.pasteXml.heading')}
            data-robot-xml-paste-input="true"
            className="min-h-[88px] resize-y font-mono text-[10.5px] leading-snug"
          />
          {error && (
            <div className="hud-error" role="alert" data-robot-xml-paste-error="true">
              {error}
            </div>
          )}
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="default"
              size="xs"
              className="flex-1"
              data-robot-xml-paste-submit="true"
              onClick={handleSubmit}
            >
              {t('robot.pasteXml.importBtn')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              {t('jointsPanel.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

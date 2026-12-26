import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { lazyNamed } from '../app/resilientLazy';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { useExclusivePopover } from '../app/popoverBus';

// Lazy-load the visual template gallery modal so heavy showcase/assembly template builders
// (and their `@barocss/cad-cae` stress presets) stay out of the cold-boot main chunk (#168).
const TemplateGalleryModal = lazyNamed(() => import('./TemplateGalleryModal'), 'TemplateGalleryModal');

interface TemplatePickerProps {
  inOverflow?: boolean;
  onCloseOverflow?: () => void;
  doc: StudioDoc;
  state: {
    templatesOpen: boolean;
    setTemplatesOpen: Dispatch<SetStateAction<boolean>>;
    templateName: string;
    setTemplateName: Dispatch<SetStateAction<string>>;
  };
  onTemplate(doc: StudioDoc, focus: HTMLElement | null, title?: string): void;
  open(file: File): Promise<boolean | void>;
  onNotice(notice: FriendlyError): void;
}

export function TemplatePicker({
  doc,
  state,
  onTemplate,
  open,
  onNotice: setToast,
  inOverflow,
  onCloseOverflow,
}: TemplatePickerProps) {
  const t = useStudioT();
  const { templatesOpen, setTemplatesOpen, templateName, setTemplateName } = state;

  const originFocus = useRef<HTMLElement | null>(null);
  const focusOnOpen = useRef(false);

  useExclusivePopover('templates', templatesOpen && !inOverflow, () => setTemplatesOpen(false));

  useEffect(() => {
    if (inOverflow) return () => setTemplatesOpen(false);
  }, [inOverflow, setTemplatesOpen]);

  const closeGallery = useCallback((restoreFocus = false) => {
    setTemplatesOpen(false);
    if (restoreFocus && !inOverflow) {
      queueMicrotask(() => originFocus.current?.focus());
    }
  }, [inOverflow, setTemplatesOpen]);

  const button = (
    <ToolIconButton
      state={templatesOpen ? 'on' : 'idle'}
      className={inOverflow ? 'tool-labeled w-full justify-start gap-2 px-2.5 py-1.5' : 'tool-labeled'}
      aria-label="New from a template"
      aria-haspopup="menu"
      aria-expanded={templatesOpen}
      data-tip={t('topbar.templatesTip')}
      data-tip-desc={t('topbar.templatesDesc')}
      onPointerDown={() => { originFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onClick={event => {
        focusOnOpen.current = event.detail === 0;
        if (event.detail === 0) originFocus.current = event.currentTarget;
        setTemplatesOpen(value => !value);
      }}
    >
      <Icon name="library_add" />
      <span className={inOverflow ? 'truncate text-[12px] font-medium' : 'tool-label'}>
        {t(inOverflow ? 'topbar.templatesTip' : 'topbar.templates')}
      </span>
    </ToolIconButton>
  );

  return (
    <span className="tpl-anchor">
      {inOverflow ? (
        <DropdownMenuItem asChild className="p-0" textValue="New from a template" onSelect={event => event.preventDefault()}>
          {button}
        </DropdownMenuItem>
      ) : button}
      {templatesOpen && (
        <Suspense fallback={null}>
          <TemplateGalleryModal
            inOverflow={inOverflow}
            onCloseOverflow={onCloseOverflow}
            doc={doc}
            templateName={templateName}
            setTemplateName={setTemplateName}
            onClose={closeGallery}
            onTemplate={onTemplate}
            open={open}
            onNotice={setToast}
            originFocus={originFocus}
            focusOnOpen={focusOnOpen}
          />
        </Suspense>
      )}
    </span>
  );
}

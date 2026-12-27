import { Button } from '@/components/ui/button';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { BUILD_SAMPLE_CATALOG, type BuildSampleId } from './buildSampleCatalog';

export interface BuildSampleGalleryProps {
  readonly variant: 'welcome' | 'drawer';
  readonly streaming: boolean;
  readonly onSelectPrompt: (promptText: string) => void;
  readonly onInstantLoad: (sampleId: BuildSampleId) => void;
  readonly onGenerateAi: (promptText: string) => void;
  readonly onClose?: () => void;
}

export function BuildSampleGallery({
  variant,
  streaming,
  onSelectPrompt,
  onInstantLoad,
  onGenerateAi,
  onClose,
}: BuildSampleGalleryProps) {
  const t = useStudioT();
  const isDrawer = variant === 'drawer';

  return (
    <section
      className={
        isDrawer
          ? 'max-h-[300px] shrink-0 overflow-y-auto border-t border-[#232836] bg-[#121620] px-3.5 py-2.5'
          : 'space-y-2.5'
      }
      data-build-sample-gallery={variant}
      data-build-samples-drawer={isDrawer ? 'true' : undefined}
    >
      {isDrawer ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#e2e8f0]">
            <Icon name="lightbulb" small className="text-[#7db4ff]" />
            <span>{t('buildMode.samples.drawerTitle', { count: BUILD_SAMPLE_CATALOG.length })}</span>
          </div>
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="size-6 p-0 text-[#94a3b8] hover:bg-[#1e2536] hover:text-white"
              onClick={onClose}
              aria-label={t('buildMode.samples.closeDrawer')}
              data-build-samples-drawer-close="true"
            >
              <Icon name="close" small />
            </Button>
          )}
        </div>
      ) : (
        <div className="px-0.5">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#f1f5f9]">
            <Icon name="lightbulb" small className="text-[#7db4ff]" />
            <span>{t('buildMode.samples.sectionTitle')}</span>
          </div>
          <p className="mt-1 text-[12px] leading-snug text-[#94a3b8]">
            {t('buildMode.samples.sectionSub')}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {BUILD_SAMPLE_CATALOG.map(sample => {
          const title = t(sample.titleKey);
          const tags = t(sample.tagsKey);
          const promptText = t(sample.promptKey);

          return (
            <div
              key={sample.id}
              className="flex flex-col justify-between rounded-xl border border-[#252b3b] bg-[#181d29]/95 p-2.5 transition-colors hover:border-[#3b82f6]/55"
              data-build-sample-card={sample.id}
            >
              <Button
                type="button"
                variant="ghost"
                className="h-auto w-full flex-col items-start justify-start gap-1.5 whitespace-normal rounded-lg p-1 text-left hover:bg-[#202738]"
                onClick={() => onSelectPrompt(promptText)}
                title={t('buildMode.samples.selectPrompt')}
                data-build-sample-fill={sample.id}
              >
                <div className="flex w-full min-w-0 items-start gap-2">
                  <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/15 text-[#7db4ff]">
                    <Icon name={sample.icon} small />
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[#f1f5f9]">
                    {title}
                  </span>
                </div>

                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="line-clamp-1 min-w-0 flex-1 text-[11px] font-medium text-[#94a3b8]">
                    {tags}
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-[#2c3448] bg-[#131722] px-1.5 py-0.5 text-[11px] font-medium text-[#7db4ff]">
                    {t('buildMode.samples.selectPrompt')}
                  </span>
                </div>

                <p className="line-clamp-2 w-full text-[12px] leading-snug text-[#cbd5e1]">
                  {promptText}
                </p>
              </Button>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#232938] pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={streaming}
                  className="h-7 flex-1 border-[#2d364b] bg-[#141925] px-2 text-[12px] font-medium text-[#e2e8f0] hover:border-primary/70 hover:bg-primary/15 hover:text-white disabled:opacity-40"
                  onClick={() => onInstantLoad(sample.id)}
                  data-build-sample-instant={sample.id}
                >
                  <span className="truncate">{t('buildMode.samples.instantLoad')}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={streaming}
                  className="h-7 flex-1 border-primary/45 bg-primary/15 px-2 text-[12px] font-semibold text-[#7db4ff] hover:border-primary hover:bg-primary/25 hover:text-white disabled:opacity-40"
                  onClick={() => onGenerateAi(promptText)}
                  data-build-sample-ai={sample.id}
                >
                  <span className="truncate">{t('buildMode.samples.aiGenerate')}</span>
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

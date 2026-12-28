import { useCallback, useEffect, useMemo, useState } from 'react';
import { ensureNodePluginsLoaded, findMissingPluginNodes, readStudioDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  buildPublicReviewShareUrl,
  CloudApiError,
  createCloudClient,
  DEFAULT_CLOUD_API_BASE_URL,
  loadCloudWorkspaceSettings,
  saveCloudWorkspaceSettings,
  type CloudProject,
  type CloudRevisionSummary,
  type CloudWorkspaceSettings,
} from '@barocss/studio-ui/cloud-client';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { withVersionsLoadTimeout } from './localVersionSnapshots';

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

const ENV_CLOUD_BASE_URL: string | undefined = (() => {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_BAROCSS_CLOUD_URL?.trim() || undefined;
  } catch {
    return undefined;
  }
})();

export interface CloudWorkspaceSectionProps {
  readonly doc: StudioDoc;
  readonly onOpen: (next: StudioDoc) => void;
  readonly suggestedName?: string;
}

function formatCloudError(error: unknown): string {
  if (error instanceof CloudApiError) {
    if (error.status === 401) return 'Unauthorized — check your BaroCSS Cloud API key in Settings.';
    if (error.status === 429) return `Quota or rate limit reached: ${error.message}`;
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy selection copy or manual copy notice.
  }
  return false;
}

import { useStudioT } from '../i18n/StudioLocaleContext';

function defaultProjectName(doc: StudioDoc, suggestedName?: string, fallbackLabel = 'Bracket-01'): string {
  const fromProp = suggestedName?.replace(/\.bcad$/i, '').trim();
  if (fromProp) return fromProp;
  const firstBodyName = doc.bodies
    ? Object.values(doc.bodies).find(entry => typeof entry?.name === 'string' && entry.name.trim())?.name?.trim()
    : undefined;
  if (firstBodyName) return firstBodyName;
  return fallbackLabel;
}

export function CloudWorkspaceSection({ doc, onOpen, suggestedName }: CloudWorkspaceSectionProps) {
  const t = useStudioT();
  const [settings, setSettings] = useState<CloudWorkspaceSettings>(() =>
    loadCloudWorkspaceSettings(ENV_CLOUD_BASE_URL),
  );
  const [draftBaseUrl, setDraftBaseUrl] = useState(settings.baseUrl);
  const [draftApiKey, setDraftApiKey] = useState(settings.apiKey);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [projects, setProjects] = useState<readonly CloudProject[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [activeProject, setActiveProject] = useState<CloudProject | null>(null);
  const [revisions, setRevisions] = useState<readonly CloudRevisionSummary[]>([]);

  const [projectName, setProjectName] = useState(() => defaultProjectName(doc, suggestedName, t('bom.untitledDoc')));
  const [projectNameEdited, setProjectNameEdited] = useState(false);
  const [revisionMessage, setRevisionMessage] = useState('');
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProject && (!projectNameEdited || !projectName.trim())) {
      setProjectName(defaultProjectName(doc, suggestedName, t('bom.untitledDoc')));
    }
  }, [activeProject, doc, projectName, projectNameEdited, suggestedName, t]);

  const client = useMemo(() => {
    try {
      return createCloudClient({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
      });
    } catch {
      return null;
    }
  }, [settings.baseUrl, settings.apiKey]);

  const clearNotices = useCallback(() => {
    setErrorMessage(null);
    setStatusMessage(null);
  }, []);

  const refreshProjects = useCallback(async (overrideSettings?: CloudWorkspaceSettings) => {
    const activeSettings = overrideSettings ?? settings;
    setBusyAction('list');
    setErrorMessage(null);
    try {
      const api = createCloudClient({
        baseUrl: activeSettings.baseUrl,
        apiKey: activeSettings.apiKey,
      });
      const res = await withVersionsLoadTimeout(api.listProjects(), 4000);
      setProjects(res.projects);
      setProjectsLoaded(true);
      setStatusMessage(`Connected (${res.projects.length} cloud project${res.projects.length === 1 ? '' : 's'})`);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [settings]);

  const handleSaveSettings = useCallback(async () => {
    clearNotices();
    try {
      const saved = saveCloudWorkspaceSettings({
        baseUrl: draftBaseUrl,
        apiKey: draftApiKey,
      });
      setSettings(saved);
      setDraftBaseUrl(saved.baseUrl);
      setDraftApiKey(saved.apiKey);
      setSettingsOpen(false);
      await refreshProjects(saved);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    }
  }, [clearNotices, draftApiKey, draftBaseUrl, refreshProjects]);

  const handleSaveNewProject = useCallback(async () => {
    if (!client) {
      setErrorMessage('Configure a valid Cloud API URL in Settings first.');
      return;
    }
    const cleanName = projectName.trim() || defaultProjectName(doc, suggestedName);
    setBusyAction('create');
    clearNotices();
    try {
      const created = await client.createProject({
        name: cleanName,
        document: doc as unknown as Readonly<Record<string, unknown>>,
        message: revisionMessage.trim() || 'Initial revision',
      });
      setActiveProject(created.project);
      setRevisions([created.revision]);
      setRevisionMessage('');
      setShareUrl(null);
      setShareCopied(false);
      setProjects(prev => [created.project, ...prev.filter(p => p.id !== created.project.id)]);
      setProjectsLoaded(true);
      setStatusMessage(`Saved "${created.project.name}" · r${created.revision.revisionNumber} (${created.revision.contentHash.slice(0, 8)})`);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [clearNotices, client, doc, projectName, revisionMessage, suggestedName]);

  const handleCommitRevision = useCallback(async () => {
    if (!client || !activeProject) return;
    setBusyAction('commit');
    clearNotices();
    try {
      const appended = await client.createRevision(activeProject.id, {
        document: doc as unknown as Readonly<Record<string, unknown>>,
        ...(revisionMessage.trim() ? { message: revisionMessage.trim() } : {}),
      });
      setActiveProject(appended.project);
      setRevisions(prev => [appended.revision, ...prev.filter(r => r.id !== appended.revision.id)]);
      setProjects(prev => prev.map(p => (p.id === appended.project.id ? appended.project : p)));
      setRevisionMessage('');
      setStatusMessage(`Committed r${appended.revision.revisionNumber} (${appended.revision.contentHash.slice(0, 8)})`);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [activeProject, clearNotices, client, doc, revisionMessage]);

  const handleLoadProject = useCallback(async (projectId: string) => {
    if (!client) return;
    setBusyAction(`load:${projectId}`);
    clearNotices();
    try {
      const loaded = await client.getProject(projectId);
      const parsed = readStudioDoc(JSON.stringify(loaded.document));
      if ('error' in parsed) {
        throw new Error(`Invalid .bcad cloud document: ${parsed.error}`);
      }
      if (findMissingPluginNodes(parsed.doc).length > 0) {
        const { resolveStudioPluginNode } = await import('../plugins/studioPluginHostV3');
        await ensureNodePluginsLoaded(parsed.doc, resolveStudioPluginNode);
      }
      onOpen(parsed.doc);
      setActiveProject(loaded.project);
      setProjectName(loaded.project.name);
      setShareUrl(null);
      setShareCopied(false);
      const revList = await client.listRevisions(projectId).catch(() => null);
      setRevisions(revList ? revList.revisions : [loaded.revision]);
      setStatusMessage(`Loaded "${loaded.project.name}" · r${loaded.revision.revisionNumber}`);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [clearNotices, client, onOpen]);

  const handleCreateShareLink = useCallback(async () => {
    if (!client || !activeProject) return;
    setBusyAction('share');
    clearNotices();
    setShareCopied(false);
    try {
      const created = await client.createShareLink(activeProject.id);
      const reviewUrl = buildPublicReviewShareUrl({
        shareToken: created.shareToken,
        cloudBaseUrl: settings.baseUrl,
      });
      setShareUrl(reviewUrl);
      const copied = await copyTextToClipboard(reviewUrl);
      setShareCopied(copied);
      setStatusMessage(
        copied
          ? 'Public read-only review link copied to clipboard.'
          : 'Public read-only review link ready to copy.',
      );
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [activeProject, clearNotices, client, settings.baseUrl]);

  const handleCopyExistingShare = useCallback(async () => {
    if (!shareUrl) return;
    const copied = await copyTextToClipboard(shareUrl);
    setShareCopied(copied);
    setStatusMessage(copied ? 'Share link copied to clipboard.' : 'Select the URL to copy manually.');
  }, [shareUrl]);

  const isBusy = busyAction !== null;
  const endpointLabel = settings.baseUrl === DEFAULT_CLOUD_API_BASE_URL
    ? t('versions.cloud.officialEndpoint')
    : settings.baseUrl.replace(/^https?:\/\//i, '');

  return (
    <section
      className="mt-2 space-y-1.5 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-2 text-[11px]"
      aria-label={t('cloudWs.sectionAria')}
      data-cloud-workspace="ready"
      data-cloud-project-id={activeProject?.id ?? ''}
      data-cloud-share-url={shareUrl ?? ''}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            BaroCSS Cloud
          </div>
          <div className="truncate font-mono text-[9px] text-muted-foreground" title={settings.baseUrl}>
            {endpointLabel}{settings.apiKey ? ` · ${t('versions.cloud.keySet')}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('cloudWs.settingsAria')}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(open => !open)}
          >
            {t('versions.cloud.settingsBtn')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('cloudWs.refreshAria')}
            disabled={isBusy}
            onClick={() => void refreshProjects()}
          >
            {busyAction === 'list' ? '…' : t('versions.cloud.syncBtn')}
          </Button>
        </div>
      </div>

      {settingsOpen && (
        <form
          className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--panel)] p-1.5"
          aria-label={t('cloudWs.settingsFormAria')}
          onSubmit={event => {
            event.preventDefault();
            void handleSaveSettings();
          }}
        >
          <TextInput
            aria-label={t('cloudWs.apiUrlAria')}
            placeholder={DEFAULT_CLOUD_API_BASE_URL}
            value={draftBaseUrl}
            onChange={event => setDraftBaseUrl(event.target.value)}
            onKeyDown={stop}
          />
          <TextInput
            aria-label={t('cloudWs.apiKeyAria')}
            type="password"
            placeholder={t('cloudWs.apiKeyPlaceholder')}
            value={draftApiKey}
            onChange={event => setDraftApiKey(event.target.value)}
            onKeyDown={stop}
          />
          <div className="flex flex-wrap items-center gap-1">
            <Button type="submit" variant="default" size="xs" disabled={isBusy} aria-label={t('cloudWs.saveSettingsAria')}>
              {t('cloudWs.saveConnectBtn')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                setDraftBaseUrl(settings.baseUrl);
                setDraftApiKey(settings.apiKey);
                setSettingsOpen(false);
              }}
            >
              {t('cloudWs.cancelBtn')}
            </Button>
          </div>
        </form>
      )}

      {!activeProject ? (
        <form
          className="space-y-1"
          aria-label={t('cloudWs.saveFormAria')}
          onSubmit={event => {
            event.preventDefault();
            void handleSaveNewProject();
          }}
        >
          <TextInput
            aria-label={t('versions.cloud.projectNameAria')}
            placeholder={t('versions.cloud.projectNamePlaceholder')}
            value={projectName}
            onChange={event => {
              setProjectNameEdited(true);
              setProjectName(event.target.value);
            }}
            onKeyDown={stop}
          />
          <TextInput
            aria-label={t('cloudWs.revisionMsgAria')}
            placeholder={t('versions.cloud.revisionMsgPlaceholder')}
            value={revisionMessage}
            onChange={event => setRevisionMessage(event.target.value)}
            onKeyDown={stop}
          />
          <Button
            type="submit"
            variant="default"
            size="xs"
            className="w-full"
            disabled={isBusy}
            aria-label={t('cloudWs.saveBtnAria')}
          >
            {busyAction === 'create' ? t('versions.cloud.savingBtn') : t('versions.cloud.saveBtn')}
          </Button>
        </form>
      ) : (
        <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--panel)] p-1.5" aria-label={t('cloudWs.activeProjectAria')}>
          <div className="flex items-center justify-between gap-1">
            <div className="min-w-0">
              <div className="truncate font-medium" title={activeProject.name}>{activeProject.name}</div>
              <div className="font-mono text-[9px] text-muted-foreground">
                Rev {activeProject.latestRevisionNumber} · {activeProject.id.slice(0, 8)}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('cloudWs.detachAria')}
              onClick={() => {
                setActiveProject(null);
                setRevisions([]);
                setShareUrl(null);
                setShareCopied(false);
              }}
            >
              {t('cloudWs.newBtn')}
            </Button>
          </div>

          <form
            className="space-y-1"
            onSubmit={event => {
              event.preventDefault();
              void handleCommitRevision();
            }}
          >
            <TextInput
              aria-label={t('cloudWs.revisionMsgAria')}
              placeholder={t('cloudWs.commitNotePlaceholder')}
              value={revisionMessage}
              onChange={event => setRevisionMessage(event.target.value)}
              onKeyDown={stop}
            />
            <div className="flex flex-wrap gap-1">
              <Button
                type="submit"
                variant="default"
                size="xs"
                className="flex-1"
                disabled={isBusy}
                aria-label={t('cloudWs.commitAria')}
              >
                {busyAction === 'commit' ? t('cloudWs.committingBtn') : t('cloudWs.commitBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="flex-1"
                disabled={isBusy}
                aria-label={t('cloudWs.copyShareAria')}
                onClick={() => void handleCreateShareLink()}
              >
                {busyAction === 'share' ? t('cloudWs.mintingBtn') : t('cloudWs.copyShareBtn')}
              </Button>
            </div>
          </form>

          {shareUrl && (
            <div
              className="space-y-1 rounded border border-primary/40 bg-primary/10 p-1.5 text-[10px]"
              aria-label={t('cloudWs.shareLinkAria')}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-medium text-[var(--studio-accent-text)]">
                  {shareCopied ? t('cloudWs.copiedReviewLink') : t('cloudWs.reviewShareLink')}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t('cloudWs.copyGeneratedAria')}
                    onClick={() => void handleCopyExistingShare()}
                  >
                    {t('cloudWs.copyBtn')}
                  </Button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--studio-accent-text)] underline"
                    aria-label={t('cloudWs.openSharedAria')}
                  >
                    {t('cloudWs.openBtn')}
                  </a>
                </div>
              </div>
              <div className="truncate font-mono text-[9px]" title={shareUrl}>{shareUrl}</div>
            </div>
          )}

          {revisions.length > 0 && (
            <div className="space-y-0.5 pt-0.5" aria-label={t('cloudWs.revisionsAria')}>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t('cloudWs.revisionsHeading', { count: revisions.length })}
              </div>
              <ul className="m-0 list-none space-y-0.5 pl-0">
                {revisions.slice(0, 5).map(rev => (
                  <li key={rev.id} className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="truncate">
                      <span className="font-mono font-semibold">r{rev.revisionNumber}</span>
                      {rev.message ? ` · ${rev.message}` : ''}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                      {rev.contentHash.slice(0, 7)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {projectsLoaded && (
        <div className="space-y-1 pt-0.5" aria-label={t('cloudWs.projectsAria')}>
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>{t('cloudWs.projectsHeading')}</span>
            <span>{projects.length}</span>
          </div>
          {projects.length === 0 ? (
            <div className="text-[10px] text-muted-foreground">{t('cloudWs.noProjects')}</div>
          ) : (
            <ul className="m-0 list-none space-y-1 pl-0">
              {projects.map(project => {
                const isActive = activeProject?.id === project.id;
                return (
                  <li
                    key={project.id}
                    className="flex items-center justify-between gap-1 rounded border border-[var(--line)]/60 bg-[var(--panel)]/60 px-1.5 py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-[10px] ${isActive ? 'font-semibold' : ''}`} title={project.name}>
                        {project.name}
                      </div>
                      <div className="font-mono text-[9px] text-muted-foreground">
                        r{project.latestRevisionNumber}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant={isActive ? 'secondary' : 'ghost'}
                      size="xs"
                      disabled={isBusy}
                      aria-label={t('cloudWs.loadProjectAria', { name: project.name })}
                      onClick={() => void handleLoadProject(project.id)}
                    >
                      {busyAction === `load:${project.id}` ? '…' : t('cloudWs.loadBtn')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {statusMessage && (
        <div className="text-[10px] text-muted-foreground" role="status" aria-label={t('cloudWs.statusAria')}>
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-1 text-[10px] text-red-400" role="alert">
          {errorMessage}
        </div>
      )}
    </section>
  );
}

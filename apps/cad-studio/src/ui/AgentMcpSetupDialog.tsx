import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Copy, ExternalLink, Sparkles, Terminal, X } from 'lucide-react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ToolIconButton } from '@/components/ui/tool-button';
import {
  AGENT_MCP_CLIENTS,
  AGENT_MCP_DEFAULT_OPTIONS,
  AGENT_MCP_DOCS_URL,
  AGENT_SKILL_MAIN_URL,
  AGENT_SKILL_TOPICS,
  buildAgentMcpSnippets,
  buildInitCommand,
  skillTopicUrl,
  suggestDocFileName,
  validateAgentMcpOptions,
  type AgentMcpClient,
  type AgentMcpLauncher,
  type AgentMcpOptions,
  type AgentMcpScope,
} from './agentMcpSetupModel';

export interface AgentMcpSetupDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Current Studio project or file name, used to pre-populate `--doc ./<name>.bcad`. */
  readonly projectName?: string | null;
  /** Optional live MCP bridge file name when a session is already active. */
  readonly liveBridgeFileName?: string | null;
  /** Optional default client tab to open on. */
  readonly initialClient?: AgentMcpClient;
}

type CopySlot = 'command' | 'config' | 'init';

const LAUNCHER_OPTIONS: readonly { readonly value: AgentMcpLauncher; readonly labelKey?: StudioI18nKey; readonly literalLabel?: string }[] = Object.freeze([
  Object.freeze({ value: 'npx', labelKey: 'mcpSetup.launcher.npx' }),
  Object.freeze({ value: 'global', literalLabel: 'barocss-cad' }),
  Object.freeze({ value: 'node', labelKey: 'mcpSetup.launcher.node' }),
]);

const SCOPE_OPTIONS: readonly { readonly value: AgentMcpScope; readonly labelKey: StudioI18nKey }[] = Object.freeze([
  Object.freeze({ value: 'user', labelKey: 'mcpSetup.scope.user' }),
  Object.freeze({ value: 'project', labelKey: 'mcpSetup.scope.project' }),
]);

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback when permissions or insecure origin block Clipboard API.
    }
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', 'true');
  area.className = 'fixed -top-96 left-0 opacity-0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(area);
  }
  return ok;
}

export function AgentMcpSetupDialog({
  open,
  onClose,
  projectName,
  liveBridgeFileName,
  initialClient = 'claude',
}: AgentMcpSetupDialogProps) {
  const t = useStudioT();
  const defaultDocPath = useMemo(() => {
    const file = liveBridgeFileName?.trim() || suggestDocFileName(projectName);
    return file.startsWith('./') || file.startsWith('/') ? file : `./${file}`;
  }, [liveBridgeFileName, projectName]);

  const [client, setClient] = useState<AgentMcpClient>(initialClient);
  const [options, setOptions] = useState<AgentMcpOptions>(() => ({
    ...AGENT_MCP_DEFAULT_OPTIONS,
    docPath: defaultDocPath,
    bridge: Boolean(liveBridgeFileName),
  }));
  const [copiedSlot, setCopiedSlot] = useState<CopySlot | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    setOptions(prev => ({
      ...prev,
      docPath: prev.docPath === AGENT_MCP_DEFAULT_OPTIONS.docPath || !prev.docPath?.trim()
        ? defaultDocPath
        : prev.docPath,
    }));
  }, [open, defaultDocPath]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const update = useCallback(<K extends keyof AgentMcpOptions>(key: K, value: AgentMcpOptions[K]) => {
    setOptions(prev => ({ ...prev, [key]: value }));
  }, []);

  const validation = useMemo(() => validateAgentMcpOptions(options), [options]);
  const snippets = useMemo(() => buildAgentMcpSnippets(client, options), [client, options]);
  const initCommand = useMemo(
    () => buildInitCommand(options, client === 'codex' ? ['codex'] : ['claude', 'codex']),
    [client, options],
  );
  const hasBlockingIssue = Object.keys(validation.issues).length > 0;

  const handleCopy = useCallback(async (slot: CopySlot, text: string) => {
    await copyTextToClipboard(text);
    setCopiedSlot(slot);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedSlot(null), 1800);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.code === 'Escape' || event.key === 'Escape') && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent
        role="dialog"
        aria-modal="true"
        className="flex max-h-[calc(100vh-40px)] w-[min(780px,calc(100vw-32px))] flex-col overflow-hidden p-0"
        data-agent-mcp-setup-dialog="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-[var(--studio-field)] text-primary">
              <Terminal className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-[14px] font-semibold tracking-tight text-foreground">
                  {t('mcpSetup.title')}
                </DialogTitle>
                <Badge variant="secondary">stdio · JSON-RPC 2.0</Badge>
              </div>
              <DialogDescription className="mt-0.5 text-[12px] text-muted-foreground">
                {t('mcpSetup.description')}
              </DialogDescription>
            </div>
          </div>
          <ToolIconButton
            size="tiny"
            aria-label={t('mcpSetup.closeAria')}
            onClick={onClose}
            data-agent-mcp-close="true"
          >
            <X className="size-4" />
          </ToolIconButton>
        </div>

        <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={t('mcpSetup.clientsAria')}>
              {AGENT_MCP_CLIENTS.map(item => {
                const active = client === item.id;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    role="tab"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    aria-selected={active}
                    data-mcp-tab={item.id}
                    onClick={() => setClient(item.id)}
                  >
                    {item.label}
                  </Button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <ToggleGroup
                type="single"
                value={options.launcher}
                onValueChange={v => { if (v) update('launcher', v as AgentMcpLauncher); }}
                aria-label={t('mcpSetup.launcherAria')}
              >
                {LAUNCHER_OPTIONS.map(item => (
                  <ToggleGroupItem key={item.value} value={item.value} data-mcp-launcher={item.value}>
                    {item.labelKey ? t(item.labelKey) : item.literalLabel}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {(client === 'claude' || client === 'codex' || client === 'cursor') && (
                <ToggleGroup
                  type="single"
                  value={options.scope}
                  onValueChange={v => { if (v) update('scope', v as AgentMcpScope); }}
                  aria-label={t('mcpSetup.scopeAria')}
                >
                  {SCOPE_OPTIONS.map(item => (
                    <ToggleGroupItem key={item.value} value={item.value} data-mcp-scope={item.value}>
                      {t(item.labelKey)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-[var(--studio-surface)]/70 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant={options.bindDoc ? 'secondary' : 'outline'}
                aria-pressed={options.bindDoc}
                data-mcp-toggle="doc"
                onClick={() => update('bindDoc', !options.bindDoc)}
              >
                {options.bindDoc && <Check className="size-3" />}
                --doc
              </Button>
              <Button
                type="button"
                size="xs"
                variant={options.stepLog ? 'secondary' : 'outline'}
                aria-pressed={options.stepLog}
                data-mcp-toggle="step-log"
                onClick={() => update('stepLog', !options.stepLog)}
              >
                {options.stepLog && <Check className="size-3" />}
                --step-log
              </Button>
              <Button
                type="button"
                size="xs"
                variant={options.structured ? 'secondary' : 'outline'}
                aria-pressed={options.structured}
                data-mcp-toggle="structured"
                onClick={() => update('structured', !options.structured)}
              >
                {options.structured && <Check className="size-3" />}
                --structured
              </Button>
              <Button
                type="button"
                size="xs"
                variant={options.bridge ? 'secondary' : 'outline'}
                aria-pressed={options.bridge}
                data-mcp-toggle="bridge"
                onClick={() => update('bridge', !options.bridge)}
              >
                {options.bridge && <Check className="size-3" />}
                {t('mcpSetup.toggle.bridge')}
              </Button>
              <span className="ml-auto text-[11px] text-muted-foreground">
                {t('mcpSetup.atomicSavesHint')}
              </span>
            </div>

            {(options.bindDoc || options.bridge || options.launcher === 'node') && (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {options.bindDoc && (
                  <div className="flex flex-col gap-1">
                    <label htmlFor="agent-mcp-doc-path" className="text-[11px] font-medium text-muted-foreground">
                      {t('mcpSetup.field.docPath')}
                    </label>
                    <Input
                      id="agent-mcp-doc-path"
                      value={options.docPath ?? ''}
                      onChange={e => update('docPath', e.currentTarget.value)}
                      placeholder={defaultDocPath}
                      data-mcp-input="doc"
                    />
                    {validation.issues.docPath && (
                      <span className="text-[11px] text-destructive">{validation.issues.docPath}</span>
                    )}
                  </div>
                )}
                {options.bridge && (
                  <div className="flex flex-col gap-1">
                    <label htmlFor="agent-mcp-bridge-url" className="text-[11px] font-medium text-muted-foreground">
                      {t('mcpSetup.field.bridgeUrl')}
                    </label>
                    <Input
                      id="agent-mcp-bridge-url"
                      value={options.bridgeUrl ?? ''}
                      onChange={e => update('bridgeUrl', e.currentTarget.value)}
                      placeholder="http://127.0.0.1:52024"
                      data-mcp-input="bridge"
                    />
                    {validation.issues.bridgeUrl && (
                      <span className="text-[11px] text-destructive">{validation.issues.bridgeUrl}</span>
                    )}
                  </div>
                )}
                {options.launcher === 'node' && (
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label htmlFor="agent-mcp-cli-path" className="text-[11px] font-medium text-muted-foreground">
                      {t('mcpSetup.field.cliPath')}
                    </label>
                    <Input
                      id="agent-mcp-cli-path"
                      value={options.cliPath ?? ''}
                      onChange={e => update('cliPath', e.currentTarget.value)}
                      placeholder="/path/to/barocss/cad/packages/barocss-cad-cli/bin/barocss-cad.mjs"
                      data-mcp-input="cli"
                    />
                    {validation.issues.cliPath && (
                      <span className="text-[11px] text-destructive">{validation.issues.cliPath}</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {snippets.command && (
            <div className="overflow-hidden rounded-lg border border-border bg-[var(--studio-field)]">
              <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-[var(--studio-surface)]/80 px-3 py-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {t('mcpSetup.cliCommandTitle')}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant={copiedSlot === 'command' ? 'default' : 'outline'}
                  disabled={hasBlockingIssue}
                  data-mcp-copy="command"
                  onClick={() => { void handleCopy('command', snippets.command!); }}
                >
                  {copiedSlot === 'command' ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copiedSlot === 'command' ? t('mcpSetup.copied') : t('mcpSetup.copyCommand')}
                </Button>
              </div>
              <pre
                className="overflow-x-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-foreground"
                data-mcp-output="command"
              >
                <code>{snippets.command}</code>
              </pre>
            </div>
          )}

          <div className="overflow-hidden rounded-lg border border-border bg-[var(--studio-field)]">
            <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-[var(--studio-surface)]/80 px-3 py-1.5">
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {snippets.configTarget}
              </span>
              <Button
                type="button"
                size="xs"
                variant={copiedSlot === 'config' ? 'default' : 'outline'}
                disabled={hasBlockingIssue}
                data-mcp-copy="config"
                onClick={() => { void handleCopy('config', snippets.config); }}
              >
                {copiedSlot === 'config' ? <Check className="size-3" /> : <Copy className="size-3" />}
                {copiedSlot === 'config'
                  ? t('mcpSetup.copied')
                  : snippets.configLanguage === 'toml' ? t('mcpSetup.copyToml') : t('mcpSetup.copyJson')}
              </Button>
            </div>
            <pre
              className="max-h-60 overflow-auto px-3 py-2 font-mono text-[11px] leading-snug text-foreground"
              data-mcp-output="config"
            >
              <code>{snippets.config}</code>
            </pre>
          </div>

          <div className="rounded-lg border border-border bg-[var(--studio-surface)]/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                <span className="text-[12px] font-medium text-foreground">
                  {t('mcpSetup.skillsTitle')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant={copiedSlot === 'init' ? 'default' : 'ghost'}
                  disabled={hasBlockingIssue}
                  data-mcp-copy="init"
                  onClick={() => { void handleCopy('init', initCommand); }}
                >
                  {copiedSlot === 'init' ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copiedSlot === 'init' ? t('mcpSetup.copiedInit') : t('mcpSetup.copySkillInit')}
                </Button>
                <a
                  href={AGENT_SKILL_MAIN_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  SKILL.md
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5" data-mcp-skills-list="true">
              {AGENT_SKILL_TOPICS.map(item => (
                <a
                  key={item.topic}
                  href={skillTopicUrl(item.topic)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-[var(--studio-field)] px-2 py-0.5 text-[11px] font-medium text-foreground no-underline transition-colors hover:border-primary/60 hover:text-primary"
                  data-mcp-skill-topic={item.topic}
                  title={`skill_reference({ topic: "${item.topic}" })`}
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{item.topic}</span>
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[var(--studio-surface)]/80 px-5 py-2.5">
          <a
            href={AGENT_MCP_DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"
            data-mcp-docs-link="true"
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
            {t('mcpSetup.guideLink')}
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>
            {t('mcpSetup.done')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

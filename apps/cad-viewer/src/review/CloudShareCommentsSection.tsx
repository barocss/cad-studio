import { memo, useCallback, useState } from 'react';
import {
  loadSavedReviewAuthor,
  saveReviewAuthor,
  type AnchorXYZ,
  type PublicSharedProject,
  type PublicSharedRevision,
  type ReviewComment,
  type ShareLinkMetadata,
} from '@barocss/studio-ui/cloud-client';
import { Checkbox } from '@barocss/studio-ui/checkbox';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import type { StudioBounds } from './studioReview';

export interface CloudShareSession {
  readonly shareToken: string;
  readonly cloudBaseUrl: string;
  readonly project: PublicSharedProject;
  readonly revision: PublicSharedRevision;
  readonly share: ShareLinkMetadata;
  readonly comments: readonly ReviewComment[];
  readonly postingComment: boolean;
  readonly refreshingComments: boolean;
  readonly commentError: string | null;
  readonly onPostComment: (input: {
    readonly author: string;
    readonly body: string;
    readonly anchor?: AnchorXYZ;
  }) => Promise<boolean>;
  readonly onRefreshComments: () => Promise<void>;
}

export interface CloudShareCommentsSectionProps {
  readonly session: CloudShareSession;
  readonly modelBounds: StudioBounds | null;
}

function formatCommentTime(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function formatCoord(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(2))) : '0';
}

function defaultAnchorStrings(bounds: StudioBounds | null): readonly [string, string, string] {
  if (!bounds) return ['0', '0', '0'];
  return [
    formatCoord((bounds.min[0] + bounds.max[0]) / 2),
    formatCoord((bounds.min[1] + bounds.max[1]) / 2),
    formatCoord(bounds.max[2]),
  ];
}

export const CloudShareCommentsSection = memo(function CloudShareCommentsSection({
  session,
  modelBounds,
}: CloudShareCommentsSectionProps) {
  const [author, setAuthor] = useState<string>(() => loadSavedReviewAuthor());
  const [body, setBody] = useState('');
  const [includeAnchor, setIncludeAnchor] = useState(false);
  const initialAnchor = defaultAnchorStrings(modelBounds);
  const [anchorX, setAnchorX] = useState(initialAnchor[0]);
  const [anchorY, setAnchorY] = useState(initialAnchor[1]);
  const [anchorZ, setAnchorZ] = useState(initialAnchor[2]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleToggleAnchor = useCallback((checked: boolean) => {
    setIncludeAnchor(checked);
    setValidationError(null);
    if (checked && modelBounds) {
      const [cx, cy, cz] = defaultAnchorStrings(modelBounds);
      setAnchorX(cx);
      setAnchorY(cy);
      setAnchorZ(cz);
    }
  }, [modelBounds]);

  const handleSubmit = useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanAuthor = author.trim();
    const cleanBody = body.trim();
    if (!cleanAuthor) {
      setValidationError('Enter your name before posting a comment.');
      return;
    }
    if (!cleanBody) {
      setValidationError('Enter a review comment.');
      return;
    }

    let anchor: AnchorXYZ | undefined;
    if (includeAnchor) {
      const x = Number(anchorX);
      const y = Number(anchorY);
      const z = Number(anchorZ);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        setValidationError('3D anchor coordinates must be finite numbers.');
        return;
      }
      anchor = Object.freeze({ x, y, z });
    }

    setValidationError(null);
    saveReviewAuthor(cleanAuthor);
    const ok = await session.onPostComment({
      author: cleanAuthor,
      body: cleanBody,
      ...(anchor ? { anchor } : {}),
    });
    if (ok) {
      setBody('');
    }
  }, [anchorX, anchorY, anchorZ, author, body, includeAnchor, session]);

  const activeError = validationError ?? session.commentError;

  return (
    <section
      className="inspector-section review-tab-panel"
      role="tabpanel"
      aria-labelledby="review-tab-comments"
      data-cloud-comments-panel="active"
    >
      <div className="cloud-share-card" data-cloud-share-project={session.project.id}>
        <div className="section-heading">
          <h4>{session.project.name}</h4>
          <span className="review-badge status-open">r{session.revision.revisionNumber}</span>
        </div>
        {session.revision.message && (
          <p className="proposal-summary">{session.revision.message}</p>
        )}
        <div className="cloud-share-meta">
          <code title={`SHA-256: ${session.revision.contentHash}`}>
            {session.revision.contentHash.slice(0, 12)}
          </code>
          <Button
            id="review-comments-refresh"
            type="button"
            variant="ghost"
            size="sm"
            className="text-button h-auto"
            disabled={session.refreshingComments || session.postingComment}
            onClick={() => void session.onRefreshComments()}
          >
            {session.refreshingComments ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      <div className="evidence-block">
        <h4>Review Comments ({session.comments.length})</h4>
        {session.comments.length === 0 ? (
          <p className="context-note">No review comments yet. Add design feedback or pin a 3D coordinate below.</p>
        ) : (
          <div className="cloud-comment-list" role="list" aria-label="Review comments" data-cloud-comments-list="true">
            {session.comments.map(comment => (
              <article
                key={comment.id}
                role="listitem"
                className="cloud-comment-card"
                data-comment-id={comment.id}
              >
                <div className="cloud-comment-header">
                  <strong className="cloud-comment-author">{comment.author}</strong>
                  <span className="history-time">{formatCommentTime(comment.createdAt)}</span>
                </div>
                <p className="cloud-comment-body">{comment.body}</p>
                {comment.anchor && (
                  <div className="cloud-comment-anchor" data-comment-anchor="true">
                    XYZ ({formatCoord(comment.anchor.x)}, {formatCoord(comment.anchor.y)}, {formatCoord(comment.anchor.z)}) mm
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      <form className="cloud-comment-form" aria-label="Post review comment" onSubmit={handleSubmit}>
        <h4>Add Review Comment</h4>
        <label className="field-label" htmlFor="review-comment-author">Reviewer</label>
        <Input
          id="review-comment-author"
          type="text"
          className="h-8 text-xs"
          placeholder="Your name"
          maxLength={100}
          value={author}
          onChange={event => setAuthor(event.target.value)}
        />
        <label className="field-label" htmlFor="review-comment-body">Comment</label>
        <Textarea
          id="review-comment-body"
          className="min-h-[72px] text-xs"
          placeholder="Add design feedback, tolerance notes, or DFM questions…"
          maxLength={4000}
          value={body}
          onChange={event => setBody(event.target.value)}
        />
        <label className="cloud-anchor-toggle" htmlFor="review-comment-anchor-toggle">
          <Checkbox
            id="review-comment-anchor-toggle"
            checked={includeAnchor}
            onChange={event => handleToggleAnchor(event.target.checked)}
          />
          <span>Attach 3D anchor coordinates (mm)</span>
        </label>
        {includeAnchor && (
          <div className="cloud-anchor-grid" aria-label="3D anchor coordinates">
            <label className="cloud-anchor-field" htmlFor="review-comment-anchor-x">
              <span>X</span>
              <Input
                id="review-comment-anchor-x"
                type="number"
                step="0.1"
                className="h-7 px-2 font-mono text-xs"
                value={anchorX}
                onChange={event => setAnchorX(event.target.value)}
              />
            </label>
            <label className="cloud-anchor-field" htmlFor="review-comment-anchor-y">
              <span>Y</span>
              <Input
                id="review-comment-anchor-y"
                type="number"
                step="0.1"
                className="h-7 px-2 font-mono text-xs"
                value={anchorY}
                onChange={event => setAnchorY(event.target.value)}
              />
            </label>
            <label className="cloud-anchor-field" htmlFor="review-comment-anchor-z">
              <span>Z</span>
              <Input
                id="review-comment-anchor-z"
                type="number"
                step="0.1"
                className="h-7 px-2 font-mono text-xs"
                value={anchorZ}
                onChange={event => setAnchorZ(event.target.value)}
              />
            </label>
          </div>
        )}
        {activeError && (
          <p className="context-note error" role="alert">{activeError}</p>
        )}
        <Button
          id="review-comment-submit"
          type="submit"
          variant="default"
          size="sm"
          className="button-primary w-full"
          disabled={session.postingComment || !author.trim() || !body.trim()}
        >
          {session.postingComment ? 'Posting…' : 'Post comment'}
        </Button>
      </form>
    </section>
  );
});

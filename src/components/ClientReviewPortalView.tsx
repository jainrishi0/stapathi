import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Eye,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import {
  addSharedReviewComment,
  createSharedReviewLink,
  getSharedReviewByToken,
  subscribeArchitectSharedReviews,
  subscribeSharedReviewComments,
  updateSharedReviewCommentStatus,
  updateSharedReviewStatus,
} from '../services/projectRepository';
import {
  NavSectionId,
  ProjectAnalysisReport,
  SharedReviewComment,
  SharedReviewSnapshot,
  UserProfile,
  VastuProject,
} from '../types/vastu';

interface ClientReviewPortalViewProps {
  mode: 'architect' | 'client';
  shareToken?: string;
  project?: VastuProject;
  analysis?: ProjectAnalysisReport;
  profile?: UserProfile | null;
  onFocusRoom?: (roomId: string | null, targetSection?: NavSectionId) => void;
  onExitToStudio?: () => void;
}

function getReviewFloorBounds(
  floor: SharedReviewSnapshot['floors'][number] | undefined
): { minX: number; minY: number; width: number; height: number } {
  if (!floor || !floor.rooms || floor.rooms.length === 0) {
    return { minX: 0, minY: 0, width: floor?.widthFt || 44, height: floor?.heightFt || 36 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of floor.rooms) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  const w = Math.max(20, maxX - minX);
  const h = Math.max(20, maxY - minY);
  return { minX, minY, width: w, height: h };
}

export const ClientReviewPortalView: React.FC<ClientReviewPortalViewProps> = ({
  mode,
  shareToken,
  project,
  analysis,
  profile,
  onFocusRoom,
  onExitToStudio,
}) => {
  const [reviews, setReviews] = useState<SharedReviewSnapshot[]>([]);
  const [activeToken, setActiveToken] = useState<string>(shareToken || '');
  const [activeSnapshot, setActiveSnapshot] = useState<SharedReviewSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState<boolean>(mode === 'client');
  const [comments, setComments] = useState<SharedReviewComment[]>([]);

  const [selectedFloorIdx, setSelectedFloorIdx] = useState<number>(0);
  const [draftPin, setDraftPin] = useState<{
    xPct: number;
    yPct: number;
    roomId?: string;
    roomName?: string;
  } | null>(null);
  const [authorName, setAuthorName] = useState<string>(
    mode === 'architect' ? profile?.displayName || 'Principal Architect' : ''
  );
  const [commentText, setCommentText] = useState<string>('');
  const [submittingComment, setSubmittingComment] = useState<boolean>(false);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(null);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [clientPreviewToken, setClientPreviewToken] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const effectiveMode: 'architect' | 'client' =
    mode === 'client' || clientPreviewToken ? 'client' : 'architect';
  const effectiveToken =
    mode === 'client' ? shareToken || '' : clientPreviewToken || activeToken;

  // Architect mode: subscribe to all shared review links for the active project
  useEffect(() => {
    if (mode !== 'architect' || !project) return;
    const ownerId = project.ownerId || 'local';
    const unsub = subscribeArchitectSharedReviews(ownerId, project.id, (list) => {
      setReviews(list);
      if (list.length > 0 && !activeToken) {
        setActiveToken(list[0].shareToken);
      } else if (list.length === 0) {
        setActiveToken('');
      }
    });
    return () => unsub();
  }, [mode, project?.id, project?.ownerId]);

  // Load active snapshot either from token (client / preview) or selected architect review
  useEffect(() => {
    if (!effectiveToken) {
      setActiveSnapshot(null);
      setLoadingSnapshot(false);
      return;
    }
    const found = reviews.find((r) => r.shareToken === effectiveToken);
    if (found && mode === 'architect' && !clientPreviewToken) {
      setActiveSnapshot(found);
      setLoadingSnapshot(false);
      return;
    }
    let mounted = true;
    setLoadingSnapshot(true);
    setPortalError(null);
    void getSharedReviewByToken(effectiveToken)
      .then((snap) => {
        if (!mounted) return;
        setActiveSnapshot(snap);
        setLoadingSnapshot(false);
      })
      .catch(() => {
        if (!mounted) return;
        setActiveSnapshot(null);
        setLoadingSnapshot(false);
      });
    return () => {
      mounted = false;
    };
  }, [effectiveToken, reviews, mode, clientPreviewToken]);

  // Subscribe live to pinned spatial comments for the active token
  useEffect(() => {
    if (!effectiveToken) {
      setComments([]);
      return;
    }
    const unsub = subscribeSharedReviewComments(effectiveToken, (list) => {
      setComments(list);
    });
    return () => unsub();
  }, [effectiveToken]);

  useEffect(() => {
    if (effectiveMode === 'client' && activeSnapshot && !authorName) {
      setAuthorName(activeSnapshot.clientName || 'Client Reviewer');
    }
  }, [effectiveMode, activeSnapshot]);

  const displayedFloor = useMemo(() => {
    if (!activeSnapshot || activeSnapshot.floors.length === 0) return undefined;
    return activeSnapshot.floors[selectedFloorIdx] || activeSnapshot.floors[0];
  }, [activeSnapshot, selectedFloorIdx]);

  const floorBounds = useMemo(() => getReviewFloorBounds(displayedFloor), [displayedFloor]);

  const floorComments = useMemo(() => {
    if (!displayedFloor) return [];
    return comments.filter((c) => c.floorId === displayedFloor.id);
  }, [comments, displayedFloor]);

  const handlePublishReview = async () => {
    if (!project || !analysis || publishing) return;
    setPublishing(true);
    setPortalError(null);
    try {
      const created = await createSharedReviewLink({
        ownerId: project.ownerId || 'local',
        projectId: project.id,
        projectName: project.name,
        propertyType: project.propertyType,
        location: project.location || '',
        clientName: project.clientName || 'Valued Client',
        firmName: profile?.firmName || 'Sthapati Architectural Vastu Studio',
        principalName: profile?.displayName || 'Principal Vastu Architect',
        status: 'active',
        allowClientComments: true,
        northAngleDeg: project.northAngleDeg,
        overallScore: analysis.overallScore,
        projectedScore: analysis.projectedScoreWithRemedies,
        brahmasthanClearPct: analysis.brahmasthanStatus.clearPercentage,
        floors: project.floors.slice(0, 12).map((fl) => ({
          id: fl.id,
          floorIndex: fl.floorIndex,
          label: fl.label,
          widthFt: fl.widthFt,
          heightFt: fl.heightFt,
          rooms: fl.rooms.slice(0, 48).map((r) => {
            const ra = analysis.roomAnalyses.find((a) => a.roomId === r.id);
            return {
              id: r.id,
              name: r.name,
              roomType: r.roomType,
              x: Number(r.x.toFixed(2)),
              y: Number(r.y.toFixed(2)),
              width: Number(r.width.toFixed(2)),
              height: Number(r.height.toFixed(2)),
              direction16: ra?.direction16,
              score: ra?.score,
              wallColourHex:
                project.colourSelections?.[r.id]?.wallHex || r.wallColourHex || '#FBF7F2',
            };
          }),
        })),
        concernsSummary: analysis.concerns.slice(0, 20).map((c) => ({
          id: c.id,
          title: c.title,
          severity: c.severity,
          targetName: c.targetName,
          actualZone: c.actualZone,
          recommendedAction: c.options[0]?.title || c.architecturalNote,
        })),
      });
      setReviews((prev) => [created, ...prev.filter((r) => r.shareToken !== created.shareToken)]);
      setActiveToken(created.shareToken);
      setActiveSnapshot(created);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Unable to publish client review link.'
      );
    } finally {
      setPublishing(false);
    }
  };

  const buildShareUrl = (token: string) => {
    if (typeof window === 'undefined') return `?review=${token}`;
    return `${window.location.origin}/?review=${encodeURIComponent(token)}`;
  };

  const handleCopyShareUrl = async (token: string) => {
    const url = buildShareUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2200);
    } catch {
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2200);
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!displayedFloor || !svgRef.current) return;
    if (activeSnapshot?.status !== 'active' && effectiveMode === 'client') return;
    if (effectiveMode === 'client' && !activeSnapshot?.allowClientComments) return;

    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const pad = 2.5;
    const vbX = floorBounds.minX - pad;
    const vbY = floorBounds.minY - pad;
    const vbW = floorBounds.width + pad * 2;
    const vbH = floorBounds.height + pad * 2;

    const normX = (e.clientX - rect.left) / rect.width;
    const normY = (e.clientY - rect.top) / rect.height;
    const planX = vbX + normX * vbW;
    const planY = vbY + normY * vbH;

    const xPct = Math.max(0, Math.min(100, ((planX - floorBounds.minX) / floorBounds.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((planY - floorBounds.minY) / floorBounds.height) * 100));

    const hitRoom = displayedFloor.rooms.find(
      (r) =>
        planX >= r.x &&
        planX <= r.x + r.width &&
        planY >= r.y &&
        planY <= r.y + r.height
    );

    setDraftPin({
      xPct: Number(xPct.toFixed(2)),
      yPct: Number(yPct.toFixed(2)),
      roomId: hitRoom?.id,
      roomName: hitRoom?.name,
    });
  };

  const handleSubmitPinComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveToken || !displayedFloor || !commentText.trim() || submittingComment) return;
    setSubmittingComment(true);
    setPortalError(null);
    const pinCoords = draftPin || { xPct: 50, yPct: 50 };
    try {
      const created = await addSharedReviewComment({
        shareToken: effectiveToken,
        authorName: authorName.trim() || (effectiveMode === 'architect' ? 'Principal Architect' : 'Client Reviewer'),
        authorRole: effectiveMode === 'architect' ? 'architect' : 'client',
        floorId: displayedFloor.id,
        roomId: pinCoords.roomId,
        roomName: pinCoords.roomName,
        xPct: pinCoords.xPct,
        yPct: pinCoords.yPct,
        message: commentText.trim(),
      });
      setComments((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [...prev, created]
      );
      setCommentText('');
      setDraftPin(null);
      setSelectedCommentId(created.id);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not post pinned plan comment.'
      );
    } finally {
      setSubmittingComment(false);
    }
  };

  const pad = 2.5;
  const viewBox = `${floorBounds.minX - pad} ${floorBounds.minY - pad} ${floorBounds.width + pad * 2} ${floorBounds.height + pad * 2}`;

  if (mode === 'client' && loadingSnapshot) {
    return (
      <div className="min-h-screen bg-[#FBF7F2] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#A64E35]" />
          <div className="font-editorial text-lg font-semibold text-[#161210]">
            Opening Client Presentation Dossier...
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'client' && !activeSnapshot) {
    return (
      <div className="min-h-screen bg-[#FBF7F2] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#DCD6C8] rounded-xl p-6 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 mx-auto text-[#9E533B]" />
          <h1 className="font-editorial text-xl font-semibold text-[#161210]">
            Review Link Unavailable
          </h1>
          <p className="text-xs text-[#5A625E] leading-relaxed">
            This client review snapshot may have been revoked by the architect or the token is invalid.
          </p>
          {onExitToStudio && (
            <button
              type="button"
              onClick={onExitToStudio}
              className="px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-lg cursor-pointer"
            >
              Return to Sthapati Studio
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={mode === 'client' ? 'min-h-screen bg-[#FBF7F2] text-[#1F1916]' : 'space-y-5'}>
      {/* Header Banner */}
      <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 rounded-xl border border-[#2E2520] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
            {effectiveMode === 'client'
              ? `${activeSnapshot?.firmName || 'Architectural Vastu Consultancy'} · Client Review Portal`
              : 'Consultancy & Review · Cloud Review Links & Live Pinned Comments'}
          </div>
          <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
            {activeSnapshot
              ? `${activeSnapshot.projectName}${activeSnapshot.clientName ? ` — For ${activeSnapshot.clientName}` : ''}`
              : project
              ? `Client Review Links — ${project.name}`
              : 'Client Review Portal'}
          </h2>
          {activeSnapshot && (
            <p className="text-xs text-[#A4B3AA] mt-0.5 font-mono tabular-nums">
              {activeSnapshot.propertyType} · {activeSnapshot.location || 'Site Calibration'} · True North {activeSnapshot.northAngleDeg}° · Score {activeSnapshot.overallScore}/100 (Target {activeSnapshot.projectedScore}/100)
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'architect' && clientPreviewToken && (
            <button
              type="button"
              onClick={() => setClientPreviewToken(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F7F2EC] bg-[#1A2A22] hover:bg-[#24392E] border border-[#344E40] rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Exit Client Preview
            </button>
          )}
          {mode === 'architect' && !clientPreviewToken && project && (
            <button
              type="button"
              disabled={publishing}
              onClick={() => void handlePublishReview()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {publishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              Publish Client Review Link
            </button>
          )}
          {mode === 'client' && onExitToStudio && (
            <button
              type="button"
              onClick={onExitToStudio}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#DF8565] border border-[#344E40] bg-[#1F1916] hover:bg-[#21332B] rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Studio Workspace
            </button>
          )}
        </div>
      </div>

      <div className={mode === 'client' ? 'max-w-7xl mx-auto px-6 py-6 space-y-5' : 'space-y-5'}>
        {portalError && (
          <div className="px-4 py-3 text-xs bg-[#FDF1F0] border border-[#F3C9C5] text-[#8E1C13] rounded-xl">
            {portalError}
          </div>
        )}

        {/* Architect Share Link Manager Strip */}
        {mode === 'architect' && !clientPreviewToken && (
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0D5] pb-2.5">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#1F1916]">
                  Published Share Links ({reviews.length})
                </h3>
                <p className="text-xs text-[#5A625E]">
                  Clients opening a shared link can inspect floorplans, Vastu ratings, and click anywhere on the plan to drop pinned comments.
                </p>
              </div>
            </div>

            {reviews.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#5A625E] space-y-2">
                <p>No review links published for this project yet.</p>
                <p>Click <strong>Publish Client Review Link</strong> above to generate a live shareable dossier URL.</p>
              </div>
            ) : (
              <div className="divide-y divide-[#EAE0D5]">
                {reviews.map((rev) => {
                  const isSel = rev.shareToken === activeToken;
                  const shareUrl = buildShareUrl(rev.shareToken);
                  return (
                    <div
                      key={rev.shareToken}
                      className={`py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                        isSel ? 'bg-[#FBF7F2] -mx-2 px-2 rounded-lg' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveToken(rev.shareToken)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#1F1916]">
                            {rev.clientName || 'Client'} · Score {rev.overallScore}/100
                          </span>
                          <span
                            className={`font-mono text-[10px] uppercase ${
                              rev.status === 'active' ? 'text-[#9E533B]' : 'text-[#B42318]'
                            }`}
                          >
                            {rev.status === 'active' ? 'Active' : 'Revoked'}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-[#5A625E] truncate mt-0.5">
                          {shareUrl}
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyShareUrl(rev.shareToken)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-[#F5EBE4] text-[#A64E35] border border-[#D4CFC3] rounded-md cursor-pointer whitespace-nowrap"
                        >
                          {copiedToken === rev.shareToken ? (
                            <Check className="w-3 h-3 text-[#9E533B]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedToken === rev.shareToken ? 'Copied' : 'Copy Link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveToken(rev.shareToken);
                            setClientPreviewToken(rev.shareToken);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] hover:bg-[#A64E35] text-white rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3 text-[#DF8565]" />
                          Preview Client Portal
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSharedReviewStatus(rev.shareToken, {
                              allowClientComments: !rev.allowClientComments,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#F7F2EC] hover:bg-[#EAE0D5] text-[#3F4743] border border-[#D4CFC3] rounded-md cursor-pointer whitespace-nowrap"
                        >
                          {rev.allowClientComments ? (
                            <Unlock className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          {rev.allowClientComments ? 'Pins Open' : 'Pins Locked'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSharedReviewStatus(rev.shareToken, {
                              status: rev.status === 'active' ? 'revoked' : 'active',
                            })
                          }
                          className={`px-2.5 py-1 text-[11px] border rounded-md cursor-pointer whitespace-nowrap ${
                            rev.status === 'active'
                              ? 'text-[#B42318] border-[#F0C6C2] bg-[#FDF2F2] hover:bg-[#FADEDE]'
                              : 'text-[#9E533B] border-[#E0C9BA] bg-[#F5EBE4]'
                          }`}
                        >
                          {rev.status === 'active' ? 'Revoke' : 'Reactivate'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Interactive Floorplan + Pinned Spatial Comments */}
        {activeSnapshot && displayedFloor && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: Interactive Floorplan with Click-to-Pin */}
            <div className="xl:col-span-7 bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#EAE0D5] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#9E533B]" />
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#1F1916]">
                      Interactive Floorplan · Click Plan to Drop Comment Pin
                    </h3>
                    <p className="text-[11px] text-[#5A625E]">
                      {floorComments.length} pin(s) on {displayedFloor.label}
                    </p>
                  </div>
                </div>
                {activeSnapshot.floors.length > 1 && (
                  <div className="flex items-center gap-1">
                    {activeSnapshot.floors.map((fl, idx) => (
                      <button
                        key={fl.id}
                        type="button"
                        onClick={() => {
                          setSelectedFloorIdx(idx);
                          setDraftPin(null);
                        }}
                        className={`px-2.5 py-1 text-[11px] font-medium border cursor-pointer ${
                          selectedFloorIdx === idx
                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-white text-[#454D49] border-[#D8D3C6]'
                        }`}
                      >
                        {fl.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 bg-[#F5F2EA]">
                <svg
                  ref={svgRef}
                  viewBox={viewBox}
                  onClick={handleSvgClick}
                  className="w-full h-[460px] bg-white border border-[#D8CBBF] rounded-lg cursor-crosshair select-none"
                >
                  {/* Rooms */}
                  {displayedFloor.rooms.map((rm) => (
                    <g key={rm.id}>
                      <rect
                        x={rm.x}
                        y={rm.y}
                        width={rm.width}
                        height={rm.height}
                        fill={rm.wallColourHex || '#FBF7F2'}
                        fillOpacity="0.88"
                        stroke="#A64E35"
                        strokeWidth="0.28"
                      />
                      <text
                        x={rm.x + rm.width / 2}
                        y={rm.y + rm.height / 2 - 0.3}
                        textAnchor="middle"
                        fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.12))}
                        fill="#1F1916"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                        fontWeight="600"
                      >
                        {rm.name}
                      </text>
                      {(rm.direction16 || rm.score !== undefined) && (
                        <text
                          x={rm.x + rm.width / 2}
                          y={rm.y + rm.height / 2 + 1.4}
                          textAnchor="middle"
                          fontSize="1.05"
                          fill="#5A625E"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {rm.direction16 || ''} {rm.score !== undefined ? `· ${rm.score}` : ''}
                        </text>
                      )}
                    </g>
                  ))}

                  {/* Existing Comment Pins */}
                  {floorComments.map((pin, idx) => {
                    const cx = floorBounds.minX + (pin.xPct / 100) * floorBounds.width;
                    const cy = floorBounds.minY + (pin.yPct / 100) * floorBounds.height;
                    const isSelected = selectedCommentId === pin.id;
                    const fillCol = pin.pinStatus === 'resolved' ? '#9E533B' : '#9E533B';
                    return (
                      <g
                        key={pin.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCommentId(pin.id);
                        }}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isSelected ? 1.55 : 1.25}
                          fill={fillCol}
                          stroke="#FFFFFF"
                          strokeWidth="0.28"
                        />
                        <text
                          x={cx}
                          y={cy + 0.42}
                          textAnchor="middle"
                          fontSize="1.05"
                          fill="#FFFFFF"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {idx + 1}
                        </text>
                      </g>
                    );
                  })}

                  {/* Draft Pin Location */}
                  {draftPin && (
                    <g>
                      <circle
                        cx={floorBounds.minX + (draftPin.xPct / 100) * floorBounds.width}
                        cy={floorBounds.minY + (draftPin.yPct / 100) * floorBounds.height}
                        r={1.45}
                        fill="#B42318"
                        fillOpacity="0.88"
                        stroke="#FFFFFF"
                        strokeWidth="0.3"
                      />
                    </g>
                  )}
                </svg>

                <div className="mt-2.5 flex flex-wrap items-center justify-between text-[11px] font-mono tabular-nums text-[#5A625E]">
                  <span>
                    Brahmasthan Clarity {activeSnapshot.brahmasthanClearPct}%
                  </span>
                  <span>
                    Vastu Score {activeSnapshot.overallScore}/100 → Projected {activeSnapshot.projectedScore}/100
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Pin Composer, Live Comment Feed & Key Recommendations */}
            <div className="xl:col-span-5 space-y-4">
              {/* New Pin Comment Form */}
              <form
                onSubmit={(e) => void handleSubmitPinComment(e)}
                className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#1F1916] flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#9E533B]" />
                    {draftPin
                      ? `New Pin at ${draftPin.roomName || 'Floorplan'} (${Math.round(draftPin.xPct)}%, ${Math.round(draftPin.yPct)}%)`
                      : 'Pin Feedback on Floorplan'}
                  </h3>
                  {draftPin && (
                    <button
                      type="button"
                      onClick={() => setDraftPin(null)}
                      className="text-[11px] text-[#5A625E] hover:text-[#1F1916] cursor-pointer"
                    >
                      Clear Pin
                    </button>
                  )}
                </div>

                {!activeSnapshot.allowClientComments && effectiveMode === 'client' ? (
                  <p className="text-xs text-[#5A625E] bg-[#FBF7F2] border border-[#DDD2C6] p-3 rounded-lg">
                    Comments are currently paused by the architect. You may inspect the plan and recommendations below.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Your name..."
                        value={authorName}
                        onChange={(e) => setAuthorName(e.target.value)}
                        className="px-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                      />
                      <div className="px-3 py-1.5 text-[11px] font-mono text-[#5A625E] bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg flex items-center">
                        {draftPin
                          ? `Target: ${draftPin.roomName || 'Plan Point'}`
                          : 'Click plan to place exact pin'}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Write your question, furniture preference, or approval note..."
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg resize-none"
                    />
                    <button
                      type="submit"
                      disabled={submittingComment || !commentText.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-lg cursor-pointer disabled:opacity-45"
                    >
                      {submittingComment ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5 text-[#DF8565]" />
                      )}
                      Post Pinned Comment
                    </button>
                  </>
                )}
              </form>

              {/* Live Pinned Comment Thread */}
              <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-2">
                  <h3 className="font-display text-sm font-semibold text-[#1F1916] flex items-center gap-1.5">
                    <MessageSquarePlus className="w-4 h-4 text-[#A64E35]" />
                    Pinned Review Thread ({floorComments.length})
                  </h3>
                  <span className="font-mono text-[10px] text-[#5A625E] tabular-nums">
                    {floorComments.filter((c) => c.pinStatus === 'open').length} open
                  </span>
                </div>

                {floorComments.length === 0 ? (
                  <p className="text-xs text-[#5A625E] py-3">
                    No pinned comments on {displayedFloor.label} yet. Click anywhere on the drawing to pin the first note.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                    {floorComments.map((pin, idx) => (
                      <div
                        key={pin.id}
                        onClick={() => setSelectedCommentId(pin.id)}
                        className={`p-3 border rounded-lg text-xs space-y-1.5 cursor-pointer transition-colors ${
                          selectedCommentId === pin.id
                            ? 'bg-[#FBF7F2] border-[#9E533B]'
                            : 'bg-white border-[#E4DFD4] hover:border-[#BDB7A8]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-semibold text-[#1F1916] flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#9E533B] tabular-nums">
                              #{idx + 1}
                            </span>
                            <span>{pin.authorName}</span>
                            <span className="font-mono text-[10px] text-[#6E7670] uppercase">
                              ({pin.authorRole})
                            </span>
                          </div>
                          <span
                            className={`font-mono text-[10px] uppercase ${
                              pin.pinStatus === 'resolved' ? 'text-[#9E533B]' : 'text-[#9E533B]'
                            }`}
                          >
                            {pin.pinStatus}
                          </span>
                        </div>

                        {pin.roomName && (
                          <div className="font-mono text-[10px] text-[#5A625E]">
                            Room: {pin.roomName}
                          </div>
                        )}
                        <p className="text-[#2C332F] leading-relaxed">{pin.message}</p>

                        {mode === 'architect' && (
                          <div className="pt-1 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void updateSharedReviewCommentStatus(
                                  effectiveToken,
                                  pin.id,
                                  pin.pinStatus === 'resolved' ? 'open' : 'resolved'
                                ).then(() => {
                                  setComments((prev) =>
                                    prev.map((c) =>
                                      c.id === pin.id
                                        ? {
                                            ...c,
                                            pinStatus:
                                              pin.pinStatus === 'resolved' ? 'open' : 'resolved',
                                          }
                                        : c
                                    )
                                  );
                                });
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-[#A64E35] hover:underline cursor-pointer"
                            >
                              {pin.pinStatus === 'resolved' ? (
                                <RefreshCw className="w-3 h-3" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              {pin.pinStatus === 'resolved' ? 'Reopen Pin' : 'Mark Resolved'}
                            </button>
                            {pin.roomId && onFocusRoom && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onFocusRoom(pin.roomId || null, 'drawing_studio');
                                }}
                                className="text-[11px] text-[#9E533B] hover:underline cursor-pointer"
                              >
                                Edit Room in 2D Plan
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Client Summary of Top Vastu Findings */}
              {activeSnapshot.concernsSummary && activeSnapshot.concernsSummary.length > 0 && (
                <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-2.5">
                  <div className="font-display text-sm font-semibold text-[#1F1916] border-b border-[#EAE0D5] pb-2">
                    Key Architectural Recommendations ({activeSnapshot.concernsSummary.length})
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                    {activeSnapshot.concernsSummary.slice(0, 6).map((c) => (
                      <div key={c.id} className="text-xs border-b border-[#F3F0E8] pb-2 last:border-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#1F1916]">{c.title}</span>
                          <span className="font-mono text-[10px] text-[#9E533B] uppercase">
                            {c.actualZone}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5A625E] mt-0.5">{c.recommendedAction}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

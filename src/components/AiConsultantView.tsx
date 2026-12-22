import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Search,
  Send,
  Sparkles,
  Upload,
  Volume2,
} from 'lucide-react';
import { ENTRANCE_32_PADAS, getDirection16Info, ROOM_RULES, VASTU_SCHOOLS } from '../data/vastuKnowledge';
import { generateDeterministicReplanVariants } from '../engine/advancedVastuStudioEngine';
import { syncFurnitureCadLayer } from '../engine/furnitureAuditEngine';
import { rasterizeDataUrlToImage } from '../engine/pdfCanvasRenderer';
import { generateThreeFurnitureVariants } from '../engine/vastuAnalysisEngine';
import { getTaskProviderPreference } from '../lib/aiRouting';
import {
  ConsultantMessage,
  Direction8,
  NavSectionId,
  ProjectAnalysisReport,
  VastuProject,
  VastuSchoolId,
} from '../types/vastu';

interface AiConsultantViewProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  messages: ConsultantMessage[];
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onSaveMessage: (role: 'user' | 'assistant', content: string, actionsApplied?: string[]) => Promise<void>;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null, targetSection?: NavSectionId) => void;
}

interface VisualAssessment {
  observedElements: string[];
  lightingAndMaterials: string;
  vastuAssessment: string;
  concerns: string[];
  improvements: { tier: string; action: string; rationale: string }[];
  missingContextNote?: string;
}

interface LiveTranscriptItem {
  id: string;
  role: 'user' | 'consultant';
  text: string;
  actions?: string[];
}

interface SearchCitationResult {
  answer: string;
  sources: { title: string; uri: string }[];
  searchQueries: string[];
}

const SUGGESTED_COMMANDS = [
  'Analyse my entire property and highlight critical concerns first.',
  'My kitchen is in the southwest and I cannot move the walls. Give me 3 practical remedies and record that constraint.',
  'Generate a Vastu-priority furniture layout for the Master Bedroom.',
  'Switch the active Vastu framework to Modern Residential Vastu.',
  'Rotate True North to 90 degrees and lock the orientation.',
  'Recommend direction-harmonized colours for the Living Room.',
];

const LIVE_VOICE_OPTIONS = [
  { id: 'Zephyr', label: 'Zephyr — Calm Architectural Guide' },
  { id: 'Kore', label: 'Kore — Clear Studio Consultant' },
  { id: 'Charon', label: 'Charon — Deep Classical Advisor' },
  { id: 'Puck', label: 'Puck — Energetic Design Partner' },
  { id: 'Fenrir', label: 'Fenrir — Executive Direct Brief' },
];

function float32ToBase64Pcm16(input: Float32Array): string {
  const int16 = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    int16[i] = s < 0 ? s * 32768 : s * 32767;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const AiConsultantView: React.FC<AiConsultantViewProps> = ({
  project,
  analysis,
  messages,
  initialPrompt,
  onClearInitialPrompt,
  onSaveMessage,
  onUpdateProject,
  focusedRoomId,
  onFocusRoom,
}) => {
  const focusedRoomAnalysis = focusedRoomId
    ? analysis.roomAnalyses.find((r) => r.roomId === focusedRoomId) || null
    : null;
  const [mode, setMode] = useState<'consultant' | 'live_voice' | 'visual'>('consultant');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [lastReasoning, setLastReasoning] = useState<{ stage: string; detail: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  // Dictation (Web Speech API) for text chat box
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Live Web Research (Google Search Grounding)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchCitationResult | null>(null);

  // Real-Time Bidirectional Voice Studio (Gemini Live API over WebSocket)
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [liveVoiceName, setLiveVoiceName] = useState<string>('Zephyr');
  const [liveMuted, setLiveMuted] = useState(false);
  const [liveTranscripts, setLiveTranscripts] = useState<LiveTranscriptItem[]>([]);
  const [liveInputDraft, setLiveInputDraft] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef<number>(0);
  const liveMutedRef = useRef<boolean>(false);
  const liveReadyRef = useRef<boolean>(false);
  const liveTranscriptEndRef = useRef<HTMLDivElement | null>(null);
  const executeToolsRef = useRef<
    ((actions: { name: string; args: Record<string, unknown> }[]) => Promise<string[]>) | null
  >(null);

  // Visual Photo Consultant state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>('image/jpeg');
  const [photoSpace, setPhotoSpace] = useState('Living Room');
  const [photoDirection, setPhotoDirection] = useState('Northeast');
  const [photoQuestion, setPhotoQuestion] = useState('');
  const [visualLoading, setVisualLoading] = useState(false);
  const [visualResult, setVisualResult] = useState<VisualAssessment | null>(null);
  const [visualSavedNote, setVisualSavedNote] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    liveMutedRef.current = liveMuted;
  }, [liveMuted]);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      setMode('consultant');
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    liveTranscriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveTranscripts]);

  const [fallbackNotice, setFallbackNotice] = useState<{ prompt: string; reason: string } | null>(null);

  // Reset transient per-project AI state and cleanup live voice session on unmount or active project change
  useEffect(() => {
    setError(null);
    setLastFailedPrompt(null);
    setLastReasoning([]);
    setSearchResult(null);
    setVisualResult(null);
    setFallbackNotice(null);
    setLiveTranscripts([]);
    setPhotoPreview(null);
    setPhotoBase64(null);
    return () => {
      stopLiveVoiceSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
  };

  const schedulePcm24kPlayback = (base64Pcm: string) => {
    try {
      let outCtx = outputAudioCtxRef.current;
      if (!outCtx || outCtx.state === 'closed') {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        outCtx = new AudioCtxCtor({ sampleRate: 24000 });
        outputAudioCtxRef.current = outCtx;
      }
      if (outCtx.state === 'suspended') {
        void outCtx.resume();
      }

      const float32 = base64Pcm16ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      const audioBuffer = outCtx.createBuffer(1, float32.length, 24000);
      audioBuffer.getChannelData(0).set(float32);

      const source = outCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(outCtx.destination);

      const startTime = Math.max(outCtx.currentTime, nextStartTimeRef.current);
      source.start(startTime);
      nextStartTimeRef.current = startTime + audioBuffer.duration;

      activeSourcesRef.current.push(source);
      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      };
    } catch (err) {
      console.warn('Live audio playback chunk error:', err);
    }
  };

  const stopLiveVoiceSession = () => {
    stopPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => undefined);
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => undefined);
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    liveReadyRef.current = false;
    setLiveStatus('idle');
  };

  const appendLiveTranscript = (role: 'user' | 'consultant', chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setLiveTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text} ${clean}`.replace(/\s+/g, ' ').trim(),
        };
        return updated;
      }
      return [...prev, { id: `lt_${Date.now()}_${Math.random()}`, role, text: clean }];
    });
  };

  const startLiveVoiceSession = async () => {
    setError(null);
    stopLiveVoiceSession();
    setLiveStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      const inCtx = new AudioCtxCtor({ sampleRate: 16000 });
      if (inCtx.state === 'suspended') {
        await inCtx.resume();
      }
      inputAudioCtxRef.current = inCtx;

      const outCtx = new AudioCtxCtor({ sampleRate: 24000 });
      if (outCtx.state === 'suspended') {
        await outCtx.resume();
      }
      outputAudioCtxRef.current = outCtx;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/vastu/live-voice`);
      wsRef.current = ws;

      const projectSummary = [
        `Project: ${project.name} (${project.propertyType}, ${project.location || 'Unspecified'})`,
        `Vastu School: ${VASTU_SCHOOLS[project.vastuSchool]?.name || project.vastuSchool}`,
        `True North: ${project.northAngleDeg}° (${project.northConfirmed ? 'Verified' : 'Pending verification'})`,
        `Overall Vastu Score: ${analysis.overallScore}/100 (Projected with remedies: ${analysis.projectedScoreWithRemedies}/100)`,
        `Brahmasthan Clarity: ${analysis.brahmasthanStatus.clearPercentage}% (${analysis.brahmasthanStatus.status})`,
        `Top Concerns: ${analysis.concerns
          .slice(0, 5)
          .map((c) => `${c.title} [${c.severity} in ${c.actualZone}]`)
          .join('; ') || 'None'}`,
        `Mapped Rooms: ${analysis.roomAnalyses
          .slice(0, 12)
          .map((r) => `${r.roomName} (${r.direction16}, ${r.score}/100)`)
          .join(', ')}`,
        `Locked Constraints: ${(project.constraints || []).join('; ') || 'None'}`,
      ].join('\n');

      const liveReadyRefLocal = { ready: false };
      liveReadyRef.current = false;

      const resampleTo16k = (input: Float32Array, fromRate: number): Float32Array => {
        if (!fromRate || Math.abs(fromRate - 16000) < 100) return input;
        const ratio = fromRate / 16000;
        const outLen = Math.max(1, Math.round(input.length / ratio));
        const out = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) {
          const idx = i * ratio;
          const lo = Math.floor(idx);
          const hi = Math.min(input.length - 1, lo + 1);
          const frac = idx - lo;
          out[i] = input[lo] * (1 - frac) + input[hi] * frac;
        }
        return out;
      };

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            voiceName: liveVoiceName,
            projectSummary,
          })
        );

        const source = inCtx.createMediaStreamSource(stream);
        const processor = inCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (liveMutedRef.current || !liveReadyRef.current || !liveReadyRefLocal.ready) return;
          const activeWs = wsRef.current;
          if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
          const rawPcm = event.inputBuffer.getChannelData(0);
          const pcm16k = resampleTo16k(rawPcm, inCtx.sampleRate);
          const base64 = float32ToBase64Pcm16(pcm16k);
          activeWs.send(JSON.stringify({ audio: base64 }));
        };

        source.connect(processor);
        // Route through a zero-gain node so ScriptProcessor stays active without echoing mic audio into speakers
        const silentGain = inCtx.createGain();
        silentGain.gain.value = 0;
        processor.connect(silentGain);
        silentGain.connect(inCtx.destination);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            toolCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
            interrupted?: boolean;
            sessionClosed?: boolean;
            error?: string;
          };

          if (msg.ready) {
            liveReadyRef.current = true;
            liveReadyRefLocal.ready = true;
            setLiveStatus('connected');
          }
          if (msg.error) {
            setError(msg.error);
            stopLiveVoiceSession();
            return;
          }
          if (msg.toolCalls && msg.toolCalls.length > 0) {
            const validCalls = msg.toolCalls
              .filter((tc) => Boolean(tc.name))
              .map((tc) => ({
                id: tc.id,
                name: String(tc.name),
                args: tc.args || {},
              }));
            void (async () => {
              const runner = executeToolsRef.current;
              const logs = runner
                ? await runner(validCalls.map((c) => ({ name: c.name, args: c.args })))
                : [];
              if (logs.length > 0) {
                setLiveTranscripts((prev) => [
                  ...prev,
                  {
                    id: `lt_act_${Date.now()}`,
                    role: 'consultant',
                    text: 'Applied requested updates directly to your live 2D/3D plan.',
                    actions: logs,
                  },
                ]);
              }
              const activeWs = wsRef.current;
              if (activeWs && activeWs.readyState === WebSocket.OPEN) {
                activeWs.send(
                  JSON.stringify({
                    type: 'toolResult',
                    responses: validCalls.map((c) => ({
                      id: c.id,
                      name: c.name,
                      response: {
                        ok: true,
                        applied: logs,
                      },
                    })),
                  })
                );
              }
            })();
          }
          if (msg.interrupted) {
            stopPlaybackQueue();
          }
          if (msg.audio) {
            schedulePcm24kPlayback(msg.audio);
          }
          if (msg.inputTranscript) {
            appendLiveTranscript('user', msg.inputTranscript);
          }
          if (msg.outputTranscript) {
            appendLiveTranscript('consultant', msg.outputTranscript);
          }
          if (msg.sessionClosed) {
            stopLiveVoiceSession();
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        setError('Live Voice WebSocket connection failed. Please verify microphone permissions and retry.');
        stopLiveVoiceSession();
      };

      ws.onclose = () => {
        liveReadyRef.current = false;
        setLiveStatus('idle');
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied or unavailable for Live Voice Consultation.'
      );
      stopLiveVoiceSession();
    }
  };

  const sendLiveTextPrompt = (text: string) => {
    const clean = text.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text: clean }));
    appendLiveTranscript('user', clean);
    setLiveInputDraft('');
  };

  /**
   * Executes real workspace mutations returned by the Central Vastu Intelligence Engine's function calls!
   */
  const executeEngineToolActions = async (
    actions: { name: string; args: Record<string, unknown> }[]
  ): Promise<string[]> => {
    if (!actions || actions.length === 0) return [];
    if (project.status === 'finalized') {
      setError('Project is Finalized (Read-Only): Reopen the project to allow AI Consultant workspace mutations.');
      return [];
    }
    const appliedLogs: string[] = [];

    const nextFloors = project.floors.map((f) => ({ ...f, rooms: f.rooms.map((r) => ({ ...r })) }));
    let nextNorth = project.northAngleDeg;
    let nextNorthConfirmed = project.northConfirmed;
    let nextSchool = project.vastuSchool;
    const nextConstraints = [...(project.constraints || [])];
    let nextRemedies = [...(project.selectedRemedies || [])];
    const nextSiteData = { ...project.siteData };
    const nextColourSelections: Record<string, { wallHex: string; accentHex: string; material: string }> = {
      ...(project.colourSelections || {}),
    };
    let mutated = false;
    let siteMutated = false;
    let coloursMutated = false;

    const VALID_DIR8: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    const findRoom = (nameOrId: string) => {
      const needle = nameOrId.toLowerCase();
      for (let fi = 0; fi < nextFloors.length; fi++) {
        const ri = nextFloors[fi].rooms.findIndex(
          (r) =>
            r.id.toLowerCase() === needle ||
            r.name.toLowerCase().includes(needle) ||
            r.roomType.toLowerCase().includes(needle)
        );
        if (ri >= 0) return { fi, ri };
      }
      return null;
    };

    for (const act of actions) {
      const args = act.args || {};

      if (act.name === 'reclassify_room') {
        const hit = findRoom(String(args.roomNameOrId || ''));
        const newType = String(args.newRoomType || '');
        if (hit && ROOM_RULES[newType]) {
          const target = nextFloors[hit.fi].rooms[hit.ri];
          target.roomType = newType;
          if (args.newName) target.name = String(args.newName).slice(0, 60);
          target.isLockedByUser = true;
          appliedLogs.push(`Reclassified "${target.name}" → ${ROOM_RULES[newType].label}`);
          mutated = true;
        }
      } else if (act.name === 'set_north_orientation') {
        const deg = Number(args.northAngleDeg);
        if (!Number.isNaN(deg)) {
          nextNorth = ((deg % 360) + 360) % 360;
          nextNorthConfirmed = args.confirmed !== false;
          appliedLogs.push(`Updated True North to ${nextNorth}° (${nextNorthConfirmed ? 'Locked' : 'Unlocked'})`);
          mutated = true;
        }
      } else if (act.name === 'add_project_constraint') {
        const c = String(args.constraint || '').trim();
        if (c && !nextConstraints.includes(c)) {
          nextConstraints.push(c.slice(0, 180));
          appliedLogs.push(`Recorded architectural constraint: "${c}"`);
          mutated = true;
        }
      } else if (act.name === 'switch_vastu_school') {
        const sid = String(args.schoolId || '') as VastuSchoolId;
        if (VASTU_SCHOOLS[sid]) {
          nextSchool = sid;
          appliedLogs.push(`Switched active Vastu school to ${VASTU_SCHOOLS[sid].name}`);
          mutated = true;
        }
      } else if (act.name === 'generate_furniture_layout') {
        const hit = findRoom(String(args.roomNameOrId || ''));
        const variant = String(args.variant || 'balanced') as
          | 'vastu_priority'
          | 'balanced'
          | 'max_function';
        if (hit && ['vastu_priority', 'balanced', 'max_function'].includes(variant)) {
          const target = nextFloors[hit.fi].rooms[hit.ri];
          const variants = generateThreeFurnitureVariants(target, nextNorth);
          target.furniture = variants[variant];
          target.activeFurnitureVariant = variant;
          nextFloors[hit.fi] = syncFurnitureCadLayer(nextFloors[hit.fi]);
          appliedLogs.push(
            `Generated ${variant.replace('_', ' ')} furniture layout for ${target.name} & synced I-FURN-VASTU CAD layer`
          );
          mutated = true;
        }
      } else if (act.name === 'apply_remedy_option') {
        const cid = String(args.concernId || '').trim();
        const cidLower = cid.toLowerCase();
        const tier = (Number(args.optionTier) || 1) as 1 | 2 | 3;
        const concern =
          analysis.concerns.find((c) => c.id === cid) ||
          analysis.concerns.find(
            (c) =>
              cidLower.length > 0 &&
              (c.targetName.toLowerCase().includes(cidLower) ||
                c.title.toLowerCase().includes(cidLower))
          );
        const opt = concern?.options.find((o) => o.tier === tier) || concern?.options[0];
        if (concern && opt) {
          nextRemedies = [
            ...nextRemedies.filter((r) => r.concernId !== concern.id),
            {
              concernId: concern.id,
              optionTier: opt.tier,
              title: opt.title,
              appliedAt: new Date().toISOString(),
              expectedScoreGain: opt.expectedScoreGain,
            },
          ];
          appliedLogs.push(`Applied Option ${opt.tier} remedy: ${opt.title}`);
          mutated = true;
        }
      } else if (act.name === 'update_room_orientation') {
        const hit = findRoom(String(args.roomNameOrId || ''));
        if (hit) {
          const target = nextFloors[hit.fi].rooms[hit.ri];
          if (args.bedHeadDirection) target.bedHeadDirection = String(args.bedHeadDirection) as Direction8;
          if (args.cookingFacingDirection)
            target.cookingFacingDirection = String(args.cookingFacingDirection) as Direction8;
          if (args.wallColourHex) target.wallColourHex = String(args.wallColourHex);
          appliedLogs.push(`Updated orientation/finish properties for ${target.name}`);
          mutated = true;
        }
      } else if (act.name === 'swap_two_rooms') {
        const hitA = findRoom(String(args.roomA || ''));
        const hitB = findRoom(String(args.roomB || ''));
        if (hitA && hitB && !(hitA.fi === hitB.fi && hitA.ri === hitB.ri)) {
          const rA = nextFloors[hitA.fi].rooms[hitA.ri];
          const rB = nextFloors[hitB.fi].rooms[hitB.ri];
          const tmpName = rA.name;
          const tmpType = rA.roomType;
          const tmpBed = rA.bedHeadDirection;
          const tmpCook = rA.cookingFacingDirection;
          rA.name = rB.name;
          rA.roomType = rB.roomType;
          rA.bedHeadDirection = rB.bedHeadDirection;
          rA.cookingFacingDirection = rB.cookingFacingDirection;
          rB.name = tmpName;
          rB.roomType = tmpType;
          rB.bedHeadDirection = tmpBed;
          rB.cookingFacingDirection = tmpCook;
          rA.furniture = generateThreeFurnitureVariants(rA, nextNorth).balanced;
          rA.activeFurnitureVariant = 'balanced';
          rB.furniture = generateThreeFurnitureVariants(rB, nextNorth).balanced;
          rB.activeFurnitureVariant = 'balanced';
          nextFloors[hitA.fi] = syncFurnitureCadLayer(nextFloors[hitA.fi]);
          if (hitB.fi !== hitA.fi) {
            nextFloors[hitB.fi] = syncFurnitureCadLayer(nextFloors[hitB.fi]);
          }
          appliedLogs.push(`Swapped room functions: "${rB.name}" ↔ "${rA.name}" & re-balanced furniture`);
          mutated = true;
        }
      } else if (act.name === 'set_main_entrance_pada') {
        const code = String(args.padaCode || '').toUpperCase().trim();
        const pada = ENTRANCE_32_PADAS.find((p) => p.code === code);
        if (pada) {
          nextSiteData.mainGatePada = pada.code;
          const dirArg = String(args.direction || pada.side).toUpperCase() as Direction8;
          nextSiteData.mainGateDirection = VALID_DIR8.includes(dirArg) ? dirArg : (pada.side as Direction8);
          appliedLogs.push(`Set Main Entrance Gate to Pada ${pada.code} (${pada.name} · ${pada.rating})`);
          siteMutated = true;
          mutated = true;
        }
      } else if (act.name === 'update_site_utility_zone') {
        const util = String(args.utility || '').toLowerCase();
        const z = String(args.zone || '').toUpperCase() as Direction8;
        if (VALID_DIR8.includes(z)) {
          if (util === 'borewell') {
            nextSiteData.borewellZone = z;
            appliedLogs.push(`Relocated Borewell / Underground Water Tank to ${z} sector`);
            siteMutated = true;
            mutated = true;
          } else if (util === 'septic') {
            nextSiteData.septicTankZone = z;
            appliedLogs.push(`Relocated Septic Tank / Waste Pit to ${z} sector`);
            siteMutated = true;
            mutated = true;
          } else if (util === 'overhead_tank') {
            nextSiteData.overheadTankZone = z;
            appliedLogs.push(`Relocated Overhead Water Tank to ${z} sector`);
            siteMutated = true;
            mutated = true;
          } else if (util === 'slope') {
            nextSiteData.slopeDirection = z;
            appliedLogs.push(`Aligned Plot Drainage Slope toward ${z}`);
            siteMutated = true;
            mutated = true;
          }
        }
      } else if (act.name === 'apply_colour_harmony_all' && args.confirm !== false) {
        let updatedCount = 0;
        const analysisByRoom = new Map(analysis.roomAnalyses.map((ra) => [ra.roomId, ra]));
        for (let fi = 0; fi < nextFloors.length; fi++) {
          for (let ri = 0; ri < nextFloors[fi].rooms.length; ri++) {
            const room = nextFloors[fi].rooms[ri];
            const ra = analysisByRoom.get(room.id);
            const zInfo = getDirection16Info(ra?.direction16 || 'N');
            const wallHex = zInfo.recommendedColours[0]?.hex || '#F5F4EF';
            const accentHex = zInfo.recommendedColours[1]?.hex || '#C86446';
            const material = zInfo.recommendedMaterials[0] || 'Honed Limestone';
            room.wallColourHex = wallHex;
            nextColourSelections[room.id] = { wallHex, accentHex, material };
            updatedCount += 1;
          }
        }
        if (updatedCount > 0) {
          appliedLogs.push(`Harmonized Pancha Mahabhuta wall colours & finishes across all ${updatedCount} rooms (2D & 3D synced)`);
          coloursMutated = true;
          mutated = true;
        }
      } else if (act.name === 'auto_replan_floorplan') {
        const tier = String(args.tier || 'balanced_rezoning');
        const variants = generateDeterministicReplanVariants(project, 0, analysis.overallScore);
        const picked =
          variants.find((v) => v.tier === tier) || variants[1] || variants[0];
        if (picked && nextFloors[0]) {
          nextFloors[0] = syncFurnitureCadLayer({
            ...nextFloors[0],
            rooms: picked.rooms,
          });
          appliedLogs.push(
            `Applied "${picked.name}" (${picked.estimatedScore}/100, ${picked.scoreDelta >= 0 ? `+${picked.scoreDelta}` : picked.scoreDelta} pts)`
          );
          mutated = true;
        }
      }
    }

    if (mutated) {
      await onUpdateProject({
        floors: nextFloors,
        northAngleDeg: nextNorth,
        northConfirmed: nextNorthConfirmed,
        vastuSchool: nextSchool,
        constraints: nextConstraints,
        selectedRemedies: nextRemedies,
        ...(siteMutated ? { siteData: nextSiteData } : {}),
        ...(coloursMutated ? { colourSelections: nextColourSelections } : {}),
      });
    }

    return appliedLogs;
  };

  executeToolsRef.current = executeEngineToolActions;

  const handleSend = async (customText?: string) => {
    const prompt = (customText ?? input).trim();
    if (!prompt || sending) return;
    setInput('');
    setError(null);
    setLastFailedPrompt(null);
    setSending(true);

    try {
      await onSaveMessage('user', prompt);
      const preferredProvider = getTaskProviderPreference('consultation');

      const resp = await fetch('/api/vastu/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userMessage: prompt,
          preferredProvider,
          projectContext: {
            name: project.name,
            category: project.category,
            propertyType: project.propertyType,
            northAngleDeg: project.northAngleDeg,
            northConfirmed: project.northConfirmed,
            vastuSchool: project.vastuSchool,
            constraints: project.constraints,
            siteData: project.siteData,
            buildingData: project.buildingData,
            selectedRemedies: project.selectedRemedies,
            rooms: analysis.roomAnalyses.map((r) => ({
              id: r.roomId,
              name: r.roomName,
              type: r.roomType,
              zone16: r.direction16,
              ideal: r.idealZones,
              score: r.score,
              areaSqFt: r.areaSqFt,
            })),
          },
          analysisContext: {
            overallScore: analysis.overallScore,
            projectedScore: analysis.projectedScoreWithRemedies,
            brahmasthan: analysis.brahmasthanStatus,
            concerns: analysis.concerns.map((c) => ({
              id: c.id,
              title: c.title,
              severity: c.severity,
              actualZone: c.actualZone,
              idealZones: c.idealZones,
            })),
          },
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Vastu Intelligence Engine request failed.');

      if (data.usedFallback) {
        setFallbackNotice({
          prompt,
          reason:
            data.fallbackReason ||
            'Live AI model was temporarily busy; responded using deterministic Vastu rules.',
        });
      } else {
        setFallbackNotice(null);
      }

      const appliedLogs = await executeEngineToolActions(data.toolActions || []);
      if (Array.isArray(data.reasoningSteps)) {
        setLastReasoning(data.reasoningSteps);
      }

      await onSaveMessage('assistant', data.reply, appliedLogs);
    } catch (err) {
      setLastFailedPrompt(prompt);
      setError(err instanceof Error ? err.message : 'Unable to reach Vastu Intelligence Engine.');
    } finally {
      setSending(false);
    }
  };

  const runGroundedWebSearch = async (customQuery?: string) => {
    const q = (customQuery ?? searchQuery).trim();
    if (!q || searchLoading) return;
    setSearchLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/vastu/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          location: project.location,
          propertyType: project.propertyType,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Google Search grounding request failed.');
      setSearchResult({
        answer: data.answer || '',
        sources: Array.isArray(data.sources) ? data.sources : [],
        searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run live web search.');
    } finally {
      setSearchLoading(false);
    }
  };

  const toggleVoice = () => {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Voice dictation is not supported in this browser. Try Live Voice Studio instead.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
      onend: () => void;
      onerror: () => void;
      start: () => void;
      stop: () => void;
    };
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result || '');
      try {
        const resized = await rasterizeDataUrlToImage(rawDataUrl, 1400);
        setPhotoMime('image/jpeg');
        setPhotoPreview(resized.dataUrl);
        setPhotoBase64(resized.dataUrl.split(',')[1] || null);
      } catch {
        setPhotoMime(file.type || 'image/jpeg');
        setPhotoPreview(rawDataUrl);
        setPhotoBase64(rawDataUrl.split(',')[1] || null);
      }
      setVisualResult(null);
    };
    reader.readAsDataURL(file);
  };

  const runVisualInspection = async () => {
    if (!photoBase64) return;
    setVisualLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/vastu/visual-inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: photoBase64,
          mimeType: photoMime,
          spaceType: photoSpace,
          direction: photoDirection,
          userQuestion: photoQuestion,
          vastuSchool: project.vastuSchool,
          preferredProvider: getTaskProviderPreference('visionCad'),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Visual inspection failed.');
      setVisualResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyse photograph.');
    } finally {
      setVisualLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Switch Header */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
              Action-Capable Spatial Reasoning · Voice · Grounded Research
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
              Vastu Intelligence Engine — Central AI Consultant
            </h2>
          </div>
          <div className="inline-flex flex-wrap items-center p-1 bg-[#221B17] rounded-lg border border-[#3C2F28]">
            <button
              type="button"
              onClick={() => setMode('consultant')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                mode === 'consultant' ? 'bg-[#C86446] text-[#161210] font-semibold' : 'text-[#C6D1CA] hover:text-white'
              }`}
            >
              Conversational Engine
            </button>
            <button
              type="button"
              onClick={() => setMode('live_voice')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                mode === 'live_voice' ? 'bg-[#C86446] text-[#161210] font-semibold' : 'text-[#C6D1CA] hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              Live Voice Studio
            </button>
            <button
              type="button"
              onClick={() => setMode('visual')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                mode === 'visual' ? 'bg-[#C86446] text-[#161210] font-semibold' : 'text-[#C6D1CA] hover:text-white'
              }`}
            >
              Visual Photo Consultant
            </button>
          </div>
        </div>

        {focusedRoomAnalysis && mode === 'consultant' && (
          <div className="px-6 py-2.5 bg-[#FBF7F2] border-t border-[#E6E1D5] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
                Focused Room Context
              </span>
              <span className="font-semibold text-[#1F1916] truncate">
                {focusedRoomAnalysis.roomName}
              </span>
              <span className="font-mono text-[11px] text-[#5E6660] tabular-nums">
                {focusedRoomAnalysis.direction16} · Score {focusedRoomAnalysis.score}/100
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void handleSend(
                    `Provide a focused Vastu audit and ideal interior orientation for ${focusedRoomAnalysis.roomName} currently in ${focusedRoomAnalysis.direction16} (score ${focusedRoomAnalysis.score}/100).`
                  )
                }
                disabled={sending}
                className="px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Audit This Room
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleSend(
                    `Give 3 practical non-demolition remedies and colour/material adjustments for ${focusedRoomAnalysis.roomName} (${focusedRoomAnalysis.direction16}).`
                  )
                }
                disabled={sending}
                className="px-2.5 py-1 text-[11px] font-medium text-[#F7F2EC] bg-[#A64E35] hover:bg-[#8B3E28] rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Suggest 3 Remedies
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 text-xs bg-[#FDF1F0] border border-[#F3C9C5] text-[#8E1C13] rounded-xl flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          {lastFailedPrompt && (
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend(lastFailedPrompt)}
              className="px-3 py-1 text-[11px] font-semibold text-white bg-[#8E1C13] hover:bg-[#70160F] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              Retry Request
            </button>
          )}
        </div>
      )}

      {fallbackNotice && (
        <div className="px-4 py-3 text-xs bg-[#FFF8E6] border border-[#E5CFA0] text-[#6B4E16] rounded-xl flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong>Fallback Mode:</strong> {fallbackNotice.reason}
          </span>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSend(fallbackNotice.prompt)}
            className="px-3 py-1 text-[11px] font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Retry with Live AI
          </button>
        </div>
      )}

      {mode === 'consultant' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Chat Thread */}
          <div className="xl:col-span-8 bg-white border border-[#DDD2C6] rounded-xl flex flex-col h-[640px]">
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {messages.length === 0 ? (
                <div className="py-6 space-y-5">
                  <div className="text-center max-w-lg mx-auto">
                    <Sparkles className="w-6 h-6 mx-auto text-[#9E533B] mb-2" />
                    <h3 className="font-display text-sm font-semibold text-[#231C18]">
                      Connected to {project.name}
                    </h3>
                    <p className="text-xs text-[#5A625E] mt-1 leading-relaxed">
                      Ask for a full property audit, challenge a room identification, lock structural constraints, rotate True North, or generate Vastu furniture layouts directly.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SUGGESTED_COMMANDS.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => void handleSend(cmd)}
                        className="text-left p-3 text-xs text-[#3F4743] bg-[#F7F2EC] hover:bg-[#F5EBE4] border border-[#DDD2C6] hover:border-[#A64E35] rounded-lg transition-colors cursor-pointer"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => {
                  const mentionedRooms =
                    m.role === 'assistant' && onFocusRoom
                      ? analysis.roomAnalyses
                          .filter(
                            (ra) =>
                              ra.roomName.length >= 3 &&
                              m.content.toLowerCase().includes(ra.roomName.toLowerCase())
                          )
                          .slice(0, 4)
                      : [];
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                          m.role === 'user'
                            ? 'bg-[#A64E35] text-white'
                            : 'bg-[#F7F2EC] border border-[#DDD2C6] text-[#231C18]'
                        }`}
                      >
                        {m.content}
                      </div>
                      {m.actionsApplied && m.actionsApplied.length > 0 && (
                        <div className="mt-1.5 max-w-[88%] space-y-1">
                          {m.actionsApplied.map((act, i) => (
                            <div
                              key={i}
                              className="inline-flex items-center gap-1.5 text-[11px] text-[#9E533B] bg-[#F5EBE4] border border-[#E0C9BA] px-2.5 py-1 rounded-md mr-1.5"
                            >
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>Action Executed: {act}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {mentionedRooms.length > 0 && onFocusRoom && (
                        <div className="mt-1.5 max-w-[88%] flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                            Jump to Room:
                          </span>
                          {mentionedRooms.map((ra) => (
                            <button
                              key={ra.roomId}
                              type="button"
                              onClick={() => onFocusRoom(ra.roomId, 'drawing_studio')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#D8D3C6] hover:border-[#A64E35] rounded transition-colors cursor-pointer whitespace-nowrap"
                              title={`Inspect ${ra.roomName} in 2D Drawing Studio`}
                            >
                              <span>{ra.roomName}</span>
                              <span className="font-mono text-[10px] text-[#7A817C]">({ra.direction16})</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {sending && (
                <div className="text-xs text-[#5A625E] italic">
                  Vastu Intelligence Engine reasoning across geometry, knowledge rules, and project constraints...
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Context-Aware Live Action Bar */}
            <div className="px-4 py-2 border-t border-[#EAE0D5] bg-[#F7F2EC] flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C] mr-0.5">
                Quick Actions:
              </span>
              {analysis.concerns.slice(0, 2).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={sending || project.status === 'finalized'}
                  onClick={() =>
                    void handleSend(
                      `Apply Option 1 minimal remedy for "${c.title}" (${c.targetName}) and explain its impact.`
                    )
                  }
                  className="px-2 py-0.5 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#D8D3C6] hover:border-[#A64E35] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  Fix: {c.targetName}
                </button>
              ))}
              <button
                type="button"
                disabled={sending || project.status === 'finalized'}
                onClick={() =>
                  void handleSend(
                    'Auto-harmonize Pancha Mahabhuta wall colours and finishes across all rooms in this plan.'
                  )
                }
                className="px-2 py-0.5 text-[11px] font-medium text-[#6B511B] bg-[#F7ECE4] hover:bg-[#F3E8CE] border border-[#DFC9B8] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                Auto-Harmonize Colours
              </button>
              <button
                type="button"
                disabled={sending || project.status === 'finalized'}
                onClick={() =>
                  void handleSend(
                    'Move borewell to NE, septic tank to NW, overhead water tank to SW, and set main entrance Pada to N4.'
                  )
                }
                className="px-2 py-0.5 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#D8D3C6] hover:border-[#A64E35] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                Optimize Site Utilities &amp; Gate
              </button>
            </div>

            {/* Composer with Dictation */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="p-3.5 border-t border-[#EAE0D5] flex items-center gap-2"
            >
              <button
                type="button"
                onClick={toggleVoice}
                className={`p-2.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  listening
                    ? 'bg-[#B42318] text-white border-[#B42318]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
                title={listening ? 'Stop Dictation' : 'Dictate Prompt'}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                type="text"
                placeholder="Instruct, question, or correct the AI (e.g., 'Do not move kitchen walls, give 3 solutions')..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
                className="flex-1 px-3.5 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>

          {/* Right Engine Reasoning Trace, Constraints & Grounded Web Search */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Live Web &amp; Code Research
                </h3>
                <Globe className="w-4 h-4 text-[#9E533B]" />
              </div>
              <p className="text-[11px] text-[#5A625E]">
                Google Search-grounded lookup for local setbacks, climate solar angles, NBC norms, and Vastu treatises with verifiable links.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runGroundedWebSearch();
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  placeholder={`e.g. Setback & daylight rules in ${project.location || 'Bengaluru'}...`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                />
                <button
                  type="submit"
                  disabled={searchLoading || !searchQuery.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {searchLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Search
                </button>
              </form>

              {searchResult && (
                <div className="pt-2.5 border-t border-[#EAE0D5] space-y-2.5 text-xs">
                  <div className="text-[#231C18] leading-relaxed whitespace-pre-wrap max-h-40 overflow-y-auto">
                    {searchResult.answer}
                  </div>
                  {searchResult.sources.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                        Grounded Citations ({searchResult.sources.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {searchResult.sources.slice(0, 6).map((src, idx) => (
                          <a
                            key={`${src.uri}_${idx}`}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md max-w-full truncate"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[200px]">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Reasoning Workflow Trace
              </h3>
              <p className="text-[11px] text-[#5A625E]">
                Understand → Interpret → Analyse → Validate → Generate → Compare → Explain → Refine
              </p>
              {lastReasoning.length > 0 ? (
                <div className="space-y-2.5 pt-2 border-t border-[#EAE0D5]">
                  {lastReasoning.map((step, i) => (
                    <div key={i} className="text-xs">
                      <div className="font-mono text-[11px] font-semibold text-[#A64E35]">
                        0{i + 1}. {step.stage}
                      </div>
                      <div className="text-[#5A625E] mt-0.5 leading-snug">{step.detail}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#5A625E] pt-2 border-t border-[#EAE0D5]">
                  Send an instruction to inspect the live multi-agent orchestration steps and executed tool mutations.
                </div>
              )}
            </div>

            <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Locked Project Constraints ({project.constraints.length})
              </h3>
              <p className="text-[11px] text-[#5A625E]">
                The AI obeys these architectural facts and never silently overrides them.
              </p>
              <ul className="space-y-1.5 pt-2 border-t border-[#EAE0D5] text-xs text-[#3F4743]">
                {project.constraints.map((c, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="font-mono text-[#9E533B]">·</span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : mode === 'live_voice' ? (
        /* ====================================================================
           REAL-TIME BIDIRECTIONAL LIVE VOICE STUDIO (Gemini Live API)
           ==================================================================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#EAE0D5] pb-3.5">
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#9E533B]">
                Real-Time Bidirectional Audio Consultation
              </div>
              <h3 className="font-display text-base font-semibold text-[#231C18] mt-1">
                Live Voice Vastu Studio
              </h3>
              <p className="text-xs text-[#5A625E] mt-1 leading-relaxed">
                Speak naturally with Sthapati&apos;s Senior Vastu Consultant while reviewing{' '}
                <strong>{project.name}</strong> ({analysis.overallScore}/100). Interrupt at any moment to ask about rooms, True North, or non-destructive remedies.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                  Consultant Voice Persona
                </label>
                <select
                  value={liveVoiceName}
                  disabled={liveStatus !== 'idle'}
                  onChange={(e) => setLiveVoiceName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg disabled:opacity-60"
                >
                  {LIVE_VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-xs space-y-1.5 font-mono tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#5A625E]">Session State</span>
                  <span
                    className={`font-semibold ${
                      liveStatus === 'connected'
                        ? 'text-[#A64E35]'
                        : liveStatus === 'connecting'
                          ? 'text-[#9E533B]'
                          : 'text-[#5A625E]'
                    }`}
                  >
                    {liveStatus === 'connected'
                      ? 'CONNECTED · 16kHz / 24kHz PCM'
                      : liveStatus === 'connecting'
                        ? 'ESTABLISHING AUDIO BRIDGE...'
                        : 'READY TO CONNECT'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5A625E]">Loaded Context</span>
                  <span className="text-[#231C18]">
                    {analysis.roomAnalyses.length} rooms · {analysis.concerns.length} findings
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {liveStatus === 'idle' ? (
                  <button
                    type="button"
                    onClick={() => void startLiveVoiceSession()}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Start Live Voice Consultation
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setLiveMuted((m) => !m)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        liveMuted
                          ? 'bg-[#FDF1F0] text-[#8E1C13] border-[#F3C9C5]'
                          : 'bg-[#F7F2EC] text-[#231C18] border-[#DDD2C6] hover:bg-[#EAE0D5]'
                      }`}
                    >
                      {liveMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {liveMuted ? 'Mic Muted' : 'Mute Mic'}
                    </button>
                    <button
                      type="button"
                      onClick={stopLiveVoiceSession}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#8E1C13] rounded-lg transition-colors cursor-pointer"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      End Call
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quick Voice Conversation Starters */}
            <div className="pt-3 border-t border-[#EAE0D5] space-y-2">
              <div className="text-[11px] font-medium text-[#5A625E]">
                Live Voice Plan-Editing Commands (when connected)
              </div>
              <div className="space-y-1.5">
                {[
                  'Give me a 30-second executive Vastu summary of this floor plan.',
                  'Rotate True North to 45 degrees and lock the orientation.',
                  'Auto-replan Floor 1 using balanced rezoning and harmonize room colours.',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={liveStatus !== 'connected'}
                    onClick={() => sendLiveTextPrompt(prompt)}
                    className="w-full text-left px-3 py-2 text-xs text-[#3F4743] bg-[#F7F2EC] hover:bg-[#F5EBE4] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Live Transcript Feed */}
          <div className="lg:col-span-7 bg-white border border-[#DDD2C6] rounded-xl flex flex-col h-[540px]">
            <div className="px-5 py-3.5 border-b border-[#EAE0D5] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#A64E35]" />
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Live Consultation Transcript
                </h3>
              </div>
              {liveTranscripts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLiveTranscripts([])}
                  className="text-[11px] text-[#5A625E] hover:text-[#231C18] cursor-pointer"
                >
                  Clear Log
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {liveTranscripts.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-2">
                  <Radio className="w-7 h-7 text-[#9E533B]" />
                  <div className="font-display text-sm font-semibold text-[#231C18]">
                    {liveStatus === 'connected'
                      ? 'Listening — speak directly into your microphone'
                      : 'Start a Live Voice Session'}
                  </div>
                  <p className="text-xs text-[#5A625E] leading-relaxed">
                    Both your spoken questions and the consultant&apos;s audio responses transcribe here in real time.
                  </p>
                </div>
              ) : (
                liveTranscripts.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-col ${
                      item.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div className="text-[10px] font-mono uppercase text-[#7A827E] mb-1">
                      {item.role === 'user' ? 'You' : `Sthapati (${liveVoiceName})`}
                    </div>
                      <div
                        className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-xs leading-relaxed ${
                          item.role === 'user'
                            ? 'bg-[#A64E35] text-white'
                            : 'bg-[#F7F2EC] border border-[#DDD2C6] text-[#231C18]'
                        }`}
                      >
                        {item.text}
                      </div>
                      {item.actions && item.actions.length > 0 && (
                        <div className="mt-1.5 max-w-[85%] flex flex-wrap gap-1.5">
                          {item.actions.map((act, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 text-[11px] text-[#9E533B] bg-[#F5EBE4] border border-[#E0C9BA] px-2 py-0.5"
                            >
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>{act}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              <div ref={liveTranscriptEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendLiveTextPrompt(liveInputDraft);
              }}
              className="p-3.5 border-t border-[#EAE0D5] flex items-center gap-2"
            >
              <input
                type="text"
                placeholder={
                  liveStatus === 'connected'
                    ? 'Or type a quick whisper prompt to the live voice consultant...'
                    : 'Connect voice session first to send live prompts...'
                }
                value={liveInputDraft}
                disabled={liveStatus !== 'connected'}
                onChange={(e) => setLiveInputDraft(e.target.value)}
                className="flex-1 px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={liveStatus !== 'connected' || !liveInputDraft.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Speak
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* AI VISUAL CONSULTANT (PHOTO UPLOAD) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#9E533B]" />
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Upload Existing Room / Site Photograph
              </h3>
            </div>
            <p className="text-xs text-[#5A625E] leading-relaxed">
              Upload a photo of a kitchen, entrance foyer, bedroom, garden, or facade for contextual Vastu &amp; interior architectural assessment.
            </p>

            <label className="block border border-dashed border-[#C9C4B8] hover:border-[#A64E35] rounded-xl p-5 text-center bg-[#F7F2EC] cursor-pointer transition-colors">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoSelect}
                className="hidden"
              />
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt="Uploaded room for visual Vastu inspection"
                  className="max-h-52 mx-auto rounded-lg object-cover"
                />
              ) : (
                <div className="space-y-1.5">
                  <Upload className="w-5 h-5 mx-auto text-[#5A625E]" />
                  <div className="text-xs font-medium text-[#231C18]">
                    Click to select room or garden photo
                  </div>
                  <div className="text-[11px] text-[#5A625E]">PNG, JPG, or WEBP</div>
                </div>
              )}
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#5A625E] mb-1">Space Type</label>
                <input
                  type="text"
                  value={photoSpace}
                  onChange={(e) => setPhotoSpace(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                  Compass Direction
                </label>
                <input
                  type="text"
                  value={photoDirection}
                  onChange={(e) => setPhotoDirection(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                Specific Question (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="e.g., Is this bed placement and mirror angle suitable?"
                value={photoQuestion}
                onChange={(e) => setPhotoQuestion(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>

            <button
              type="button"
              disabled={!photoBase64 || visualLoading}
              onClick={() => void runVisualInspection()}
              className="w-full py-2.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-50"
            >
              {visualLoading ? 'Inspecting Photograph...' : 'Run Visual Vastu Assessment'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-sm font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-3">
              Visual Inspection Report
            </h3>
            {visualResult ? (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-semibold text-[#231C18] mb-1">Observed Architectural Elements</div>
                  <p className="text-[#5A625E]">{visualResult.observedElements.join(' · ')}</p>
                </div>
                <div>
                  <div className="font-semibold text-[#231C18] mb-1">Lighting &amp; Materiality</div>
                  <p className="text-[#3F4743] leading-relaxed">{visualResult.lightingAndMaterials}</p>
                </div>
                <div>
                  <div className="font-semibold text-[#231C18] mb-1">Contextual Vastu Assessment</div>
                  <p className="text-[#3F4743] leading-relaxed">{visualResult.vastuAssessment}</p>
                </div>
                {visualResult.concerns.length > 0 && (
                  <div>
                    <div className="font-semibold text-[#B42318] mb-1">Identified Visual Concerns</div>
                    <ul className="list-disc list-inside text-[#3F4743] space-y-1">
                      {visualResult.concerns.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="space-y-2.5 pt-2 border-t border-[#EAE0D5]">
                  <div className="font-semibold text-[#231C18]">Three-Tier Practical Improvements</div>
                  {visualResult.improvements.map((imp, i) => (
                    <div key={i} className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                      <div className="font-mono text-[11px] font-semibold text-[#A64E35]">
                        {imp.tier}
                      </div>
                      <div className="font-medium text-[#231C18] mt-0.5">{imp.action}</div>
                      <div className="text-[#5A625E] mt-0.5">{imp.rationale}</div>
                    </div>
                  ))}
                </div>
                {visualResult.missingContextNote && (
                  <p className="text-[11px] text-[#7A827E] italic">{visualResult.missingContextNote}</p>
                )}

                <div className="pt-3 border-t border-[#EAE0D5] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#5A625E]">
                    {visualSavedNote ? (
                      <span className="text-[#9E533B] font-medium">{visualSavedNote}</span>
                    ) : (
                      "Log observed photo findings into this project's permanent architectural constraints."
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={project.status === 'finalized'}
                    onClick={async () => {
                      const summaryItems = [
                        ...visualResult.concerns.slice(0, 2).map((c) => `Photo Audit (${photoSpace} · ${photoDirection}): ${c}`),
                        ...(visualResult.improvements[0]
                          ? [`Photo Action (${photoSpace}): ${visualResult.improvements[0].action}`]
                          : []),
                      ];
                      if (summaryItems.length === 0) return;
                      const merged = Array.from(
                        new Set([...(project.constraints || []), ...summaryItems.map((s) => s.slice(0, 180))])
                      );
                      await onUpdateProject({ constraints: merged });
                      setError(null);
                      setVisualSavedNote(`Saved ${summaryItems.length} photo finding(s) to project constraints.`);
                      setLastReasoning([
                        {
                          stage: 'Visual Audit Logged',
                          detail: `Saved ${summaryItems.length} photo finding(s) for ${photoSpace} (${photoDirection}) into project constraints.`,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Save Findings to Project Constraints
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center text-xs text-[#5A625E]">
                Upload a photograph on the left to receive a real multimodal architectural &amp; Vastu review.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

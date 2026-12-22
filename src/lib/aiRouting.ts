import { AiProviderId, AiTaskKey, AiTaskRoutingConfig } from '../types/vastu';

const TASK_ROUTING_KEY = 'sthapati_ai_task_routing_v1';
const LEGACY_PROVIDER_KEY = 'sthapati_ai_provider';

export const DEFAULT_AI_TASK_ROUTING: AiTaskRoutingConfig = {
  consultation: 'auto',
  visionCad: 'auto',
  replan: 'auto',
  interiorRender: 'auto',
};

export function loadAiTaskRouting(): AiTaskRoutingConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_AI_TASK_ROUTING };
  try {
    const raw = window.localStorage.getItem(TASK_ROUTING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiTaskRoutingConfig>;
      return {
        consultation: parsed.consultation || 'auto',
        visionCad:
          parsed.visionCad && parsed.visionCad !== ('openrouter' as AiProviderId)
            ? parsed.visionCad
            : 'auto',
        replan: parsed.replan || 'auto',
        interiorRender:
          parsed.interiorRender === 'openai' || parsed.interiorRender === 'gemini'
            ? parsed.interiorRender
            : 'auto',
      };
    }
    const legacy = window.localStorage.getItem(LEGACY_PROVIDER_KEY) as AiProviderId | null;
    if (legacy) {
      return {
        consultation: legacy,
        visionCad: legacy === 'openrouter' ? 'auto' : legacy,
        replan: legacy,
        interiorRender: legacy === 'openai' || legacy === 'gemini' ? legacy : 'auto',
      };
    }
  } catch {
    // ignore storage parse error
  }
  return { ...DEFAULT_AI_TASK_ROUTING };
}

export function saveAiTaskRouting(config: AiTaskRoutingConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TASK_ROUTING_KEY, JSON.stringify(config));
    window.localStorage.setItem(LEGACY_PROVIDER_KEY, config.consultation);
  } catch {
    // ignore storage errors
  }
}

export function getTaskProviderPreference(task: AiTaskKey): string {
  const cfg = loadAiTaskRouting();
  return cfg[task] || 'auto';
}

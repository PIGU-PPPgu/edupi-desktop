// M111: Pure global reading typography scale helpers (zero React Native imports for Node unit tests)

export type EduPiFontScalePreset = 'compact' | 'standard' | 'comfort';

export interface FontScaleOption {
  id: EduPiFontScalePreset;
  label: string;
  multiplier: number;
  desc: string;
}

export const FONT_SCALE_OPTIONS: readonly FontScaleOption[] = [
  { id: 'compact', label: '紧凑', multiplier: 0.93, desc: '同屏容纳更多名单与试题' },
  { id: 'standard', label: '标准', multiplier: 1.0, desc: '平衡清晰度与信息密度' },
  { id: 'comfort', label: '舒适', multiplier: 1.09, desc: '长文教案与深夜批阅更护眼' },
];

export function isValidFontScalePreset(raw: unknown): raw is EduPiFontScalePreset {
  return raw === 'compact' || raw === 'standard' || raw === 'comfort';
}

export function getFontScaleMultiplier(preset: EduPiFontScalePreset): number {
  const hit = FONT_SCALE_OPTIONS.find((opt) => opt.id === preset);
  return hit ? hit.multiplier : 1.0;
}

export function getFontScaleLabel(preset: EduPiFontScalePreset): string {
  const hit = FONT_SCALE_OPTIONS.find((opt) => opt.id === preset);
  return hit ? hit.label : '标准';
}

interface TextStyleSpec {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: '400' | '500' | '600' | '700';
  readonly letterSpacing?: number;
}

export function resolveScaledTypography<T extends Record<string, TextStyleSpec>>(
  base: T,
  preset: EduPiFontScalePreset,
): T {
  const factor = getFontScaleMultiplier(preset);
  if (factor === 1) return base;
  const scaled = {} as Record<string, TextStyleSpec>;
  for (const [key, spec] of Object.entries(base)) {
    scaled[key] = {
      ...spec,
      fontSize: Math.max(10, Math.round(spec.fontSize * factor)),
      lineHeight: Math.max(13, Math.round(spec.lineHeight * factor)),
    };
  }
  return scaled as T;
}

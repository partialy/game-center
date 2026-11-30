import { useState, type ReactNode } from 'react';
import { Check, HelpCircle, Minus, Plus } from 'lucide-react';

interface GameSectionHeaderProps {
  title: string;
  action?: ReactNode;
  className?: string;
}

/**
 * 游戏原生分组标题条：左侧柔和渐变光带 + 底部渐隐细线，
 * 取代网页风格的嵌套圆角大卡片。
 */
export function GameSectionHeader({
  title,
  action,
  className = '',
}: GameSectionHeaderProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 py-1.5 px-3 rounded-r-[3px] bg-gradient-to-r from-[color-mix(in_srgb,var(--accent)_16%,transparent)] via-white/[0.04] to-transparent border-b border-white/10 ${className}`}
    >
      <h3 className="text-xs sm:text-[13px] font-semibold tracking-wide text-[#E6EEF9]">
        {title}
      </h3>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface GameHelpHintProps {
  hint: string;
  label: string;
}

function GameHelpHint({ hint, label }: GameHelpHintProps) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={`${label}说明`}
        aria-expanded={open}
        title={hint}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        className="w-5 h-5 inline-flex items-center justify-center text-[#7E90AC] hover:text-[#D5E1F2] transition-colors cursor-pointer"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-full mt-1.5 z-30 w-56 px-2.5 py-1.5 rounded-[4px] bg-[#131D30] border border-white/18 shadow-xl text-[11px] leading-relaxed text-[#CBD7EA] font-normal whitespace-normal"
        >
          {hint}
        </span>
      )}
    </span>
  );
}

interface GameCheckboxRowProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  hint?: string;
  checkedText?: string;
  uncheckedText?: string;
  testId?: string;
}

/**
 * 游戏原生勾选开关行：标签 + 可选问号说明 + 战术方框复选框 + 状态文案（开启 / 关闭）。
 */
export function GameCheckboxRow({
  label,
  checked,
  onChange,
  disabled = false,
  hint,
  checkedText = '开启',
  uncheckedText = '关闭',
  testId,
}: GameCheckboxRowProps) {
  return (
    <div
      className={`min-h-[42px] flex items-center justify-between gap-4 ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[13px] sm:text-sm font-medium text-[#DCE6F5] truncate">
          {label}
        </span>
        {hint && <GameHelpHint hint={hint} label={label} />}
      </div>

      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        data-testid={testId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="group inline-flex items-center gap-2.5 min-h-[40px] px-1 shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      >
        <span
          className={`w-[22px] h-[22px] rounded-[3px] border flex items-center justify-center transition-colors ${
            checked
              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_0_10px_color-mix(in_srgb,var(--accent)_40%,transparent)]'
              : 'bg-[#101828] border-[#4B5E7D] text-transparent group-hover:border-[#829AC0]'
          }`}
        >
          <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
        </span>
        <span
          className={`text-[13px] sm:text-sm font-medium w-9 text-left whitespace-nowrap transition-colors ${
            checked ? 'text-[#F3F7FD]' : 'text-[#7384A1]'
          }`}
        >
          {checked ? checkedText : uncheckedText}
        </span>
      </button>
    </div>
  );
}

export interface GameSegmentedOption {
  id: string;
  label: string;
  testId?: string;
}

interface GameSegmentedRowProps {
  label: string;
  options: GameSegmentedOption[];
  selectedId: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  hint?: string;
  description?: string;
}

/**
 * 游戏原生连体分段挡位行（如：浅色 | 深色 | 跟随系统 / 单人 | 多人 | 乱斗）。
 */
export function GameSegmentedRow({
  label,
  options,
  selectedId,
  onChange,
  disabled = false,
  hint,
  description,
}: GameSegmentedRowProps) {
  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5">
        <div className="flex items-center gap-1.5 sm:w-36 shrink-0">
          <span className="text-[13px] sm:text-sm font-medium text-[#DCE6F5] truncate">
            {label}
          </span>
          {hint && <GameHelpHint hint={hint} label={label} />}
        </div>

        <div
          role="radiogroup"
          aria-label={label}
          className="inline-flex flex-wrap sm:flex-nowrap items-stretch rounded-[4px] overflow-hidden border border-white/14 bg-[#11192A]/90 divide-x divide-white/10"
        >
          {options.map((opt) => {
            const active = opt.id === selectedId;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={opt.testId}
                disabled={disabled}
                onClick={() => onChange(opt.id)}
                className={`min-w-[68px] sm:min-w-[88px] h-9 sm:h-[38px] px-3 sm:px-4 text-xs sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                    : 'text-[#96A7C2] hover:text-[#EAF1FB] hover:bg-white/[0.06] font-medium'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {description && (
        <p className="text-[11px] sm:text-xs text-[#7D8FA9] sm:pl-[164px] leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}

interface GameStepperRowProps {
  id?: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  unit?: string;
  disabled?: boolean;
  hasError?: boolean;
  testId?: string;
  onChange: (next: number) => void;
}

/**
 * 游戏原生开放式数值步进调节行：左侧文字标签 + 右侧矩形战术步进器（无多层套盒）。
 */
export function GameStepperRow({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  integer = false,
  unit,
  disabled = false,
  hasError = false,
  testId,
  onChange,
}: GameStepperRowProps) {
  const safeVal = Number.isFinite(value) ? value : min ?? 0;
  const precision = integer ? 0 : step < 0.1 ? 2 : step < 1 ? 1 : 0;

  const commit = (raw: number) => {
    let next = integer ? Math.round(raw) : Number(raw.toFixed(precision));
    if (typeof min === 'number') next = Math.max(min, next);
    if (typeof max === 'number') next = Math.min(max, next);
    onChange(next);
  };

  const atMin = typeof min === 'number' && safeVal <= min + 1e-9;
  const atMax = typeof max === 'number' && safeVal >= max - 1e-9;

  return (
    <div
      className={`min-h-[42px] flex items-center justify-between gap-3 ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <label
        htmlFor={id}
        className="text-[13px] sm:text-sm font-medium text-[#DCE6F5] truncate min-w-0"
      >
        {label}
      </label>

      <div
        className={`inline-flex items-center rounded-[4px] border bg-[#11192A]/90 overflow-hidden shrink-0 ${
          hasError ? 'border-red-500/80' : 'border-white/14'
        }`}
      >
        <button
          type="button"
          aria-label={`减少${label}`}
          disabled={disabled || atMin}
          onClick={() => commit(safeVal - step)}
          className="w-9 h-9 flex items-center justify-center text-[#B8C7DF] hover:bg-white/[0.08] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <div className="flex items-center justify-center px-1.5 w-[96px] border-x border-white/10">
          <input
            id={id}
            data-testid={testId}
            aria-label={label}
            type="number"
            disabled={disabled}
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(value) ? value : ''}
            onChange={(e) => {
              const parsed = e.target.value === '' ? Number.NaN : Number(e.target.value);
              onChange(parsed);
            }}
            onBlur={() => {
              if (!Number.isFinite(value)) commit(min ?? 0);
            }}
            className="no-spin-input w-11 bg-transparent text-center font-mono-num text-[13px] font-semibold text-[#F4F8FF] focus:outline-none"
          />
          {unit && (
            <span className="text-[11px] text-[#7E90AC] select-none whitespace-nowrap">
              {unit}
            </span>
          )}
        </div>

        <button
          type="button"
          aria-label={`增加${label}`}
          disabled={disabled || atMax}
          onClick={() => commit(safeVal + step)}
          className="w-9 h-9 flex items-center justify-center text-[#B8C7DF] hover:bg-white/[0.08] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

interface GameSliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  hint?: string;
  testId?: string;
  onChange: (next: number) => void;
}

/**
 * 游戏原生开放式滑块调节行：左标签 + 中间轨道滑块 + 右侧等宽数值。
 */
export function GameSliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  disabled = false,
  hint,
  testId,
  onChange,
}: GameSliderRowProps) {
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5 ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div className="flex items-center gap-1.5 sm:w-36 shrink-0">
        <span className="text-[13px] sm:text-sm font-medium text-[#DCE6F5] truncate">
          {label}
        </span>
        {hint && <GameHelpHint hint={hint} label={label} />}
      </div>

      <div className="flex-1 max-w-[380px] flex items-center gap-3.5">
        <input
          type="range"
          aria-label={label}
          data-testid={testId}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="game-settings-range flex-1 h-7 cursor-pointer disabled:cursor-not-allowed"
        />
        <span className="font-mono-num text-xs sm:text-[13px] font-semibold text-[#F1F6FE] w-12 text-right shrink-0">
          {value}
          {unit}
        </span>
      </div>
    </div>
  );
}

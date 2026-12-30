import React from 'react';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';

export const primaryButton = `${BUTTON_BASE} bg-teal-700 text-white hover:bg-teal-800`;
export const secondaryButton = `${BUTTON_BASE} bg-slate-200/70 text-slate-800 hover:bg-slate-200`;
export const dangerButton = `${BUTTON_BASE} bg-red-700 text-white hover:bg-red-800`;
export const textButton =
  'text-sm font-medium text-teal-800 underline underline-offset-4 decoration-teal-800/30 hover:decoration-teal-800';
export const iconButton =
  'inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition-colors shrink-0';
export const fieldInput =
  'h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900';
export const fieldLabel = 'block mb-1.5 text-sm text-slate-600';
export const card = 'bg-white border border-slate-200 rounded-xl';

interface SegmentedControlProps<T extends string> {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center sm:gap-1 h-9 p-1 w-fit max-w-full bg-slate-200/70 rounded-lg overflow-x-auto scrollbar-none"
    >
      {options.map(([optionValue, optionLabel]) => (
        <button
          key={optionValue}
          type="button"
          aria-pressed={value === optionValue}
          onClick={() => onChange(optionValue)}
          className={`h-7 px-2 sm:px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            value === optionValue
              ? 'bg-white text-slate-900'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {optionLabel}
        </button>
      ))}
    </div>
  );
}

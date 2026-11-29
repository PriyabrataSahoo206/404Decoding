import React from 'react';
import { LanguagePreset } from '../types/invoice';

export const SUPPORTED_LANGUAGES: LanguagePreset[] = [
  'Hinglish',
  'Hindi',
  'English',
  'Odia',
  'Marathi',
];

interface LanguageSelectorProps {
  selectedLanguage: LanguagePreset;
  onSelectLanguage: (lang: LanguagePreset) => void;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  selectedLanguage,
  onSelectLanguage,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
      <span className="text-xs font-semibold text-slate-500 mr-1 whitespace-nowrap">
        Language Preset:
      </span>
      <div
        role="group"
        aria-label="Language Preset Selector"
        className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full"
      >
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = selectedLanguage === lang;
          return (
            <button
              key={lang}
              type="button"
              onClick={() => onSelectLanguage(lang)}
              aria-pressed={isSelected}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              {lang}
            </button>
          );
        })}
      </div>
    </div>
  );
};

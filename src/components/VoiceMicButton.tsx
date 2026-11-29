import React, { useState } from 'react';
import { Mic, MicOff, Upload, Send, ShieldCheck } from 'lucide-react';
import { LanguagePreset, VoiceRescueState } from '../types/invoice';
import { CONFIDENCE_THRESHOLD } from '../voice/vadNoiseGuard';

interface VoiceMicButtonProps {
  voiceState: VoiceRescueState;
  isRecording: boolean;
  selectedLanguage: LanguagePreset;
  syncedInvoiceCount: number;
  lastConfidence?: number | null;
  onToggleMic: () => void;
  onOpenUploadDrawer: () => void;
  onSubmitTextFallback: (query: string) => void;
}

export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  voiceState,
  isRecording,
  selectedLanguage,
  syncedInvoiceCount,
  lastConfidence = null,
  onToggleMic,
  onOpenUploadDrawer,
  onSubmitTextFallback,
}) => {
  const [textInput, setTextInput] = useState('');

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = textInput;
    setTextInput('');
    onSubmitTextFallback(q);
  };

  return (
    <section
      id="voice-investigator"
      aria-label="Voice Investigation Control Deck"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6"
    >
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>State:</span>
            <strong className="text-slate-900">{voiceState}</strong>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {syncedInvoiceCount}{' '}
              {syncedInvoiceCount === 1 ? 'Invoice Synced' : 'Invoices Synced'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              VAD Guard &ge; {Math.round(CONFIDENCE_THRESHOLD * 100)}%
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Ask About Any Delayed Buyer Payment
          </h1>
        </div>
      </div>

      {/* Large Pulsing "Tap & Speak" Button */}
      <div className="flex flex-col items-center justify-center py-3 text-center space-y-4">
        <button
          type="button"
          onClick={onToggleMic}
          aria-label={
            isRecording
              ? 'Stop Recording Speech'
              : 'Tap and Speak your buyer payment query'
          }
          className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center gap-1.5 transition-transform active:scale-95 shadow-lg ${
            isRecording
              ? 'bg-red-600 hover:bg-red-700 text-white ring-8 ring-red-100'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white ring-8 ring-emerald-50'
          }`}
        >
          {isRecording ? (
            <>
              <MicOff className="w-9 h-9" />
              <span className="text-xs font-bold">Stop &amp; Send</span>
            </>
          ) : (
            <>
              <Mic className="w-9 h-9" />
              <span className="text-sm font-bold">Tap &amp; Speak</span>
            </>
          )}
        </button>

        <div className="max-w-md space-y-1">
          <p className="text-sm font-semibold text-slate-800">
            {isRecording
              ? `Listening in ${selectedLanguage}... Speak buyer name & payment issue`
              : `Speak in ${selectedLanguage} (understands GRN, PO, challan, GST, lakh, pending)`}
          </p>
          <p className="text-xs text-slate-500">
            {syncedInvoiceCount === 0
              ? 'No invoices synced yet. Upload your real invoices, POs, GRNs, or call audio first.'
              : `${syncedInvoiceCount} real invoice record(s) synced in localStorage for ML risk & discrepancy audit.`}
          </p>
          {typeof lastConfidence === 'number' && lastConfidence > 0 && (
            <p className="text-[11px] font-mono text-slate-500">
              Last Audio Confidence: {Math.round(lastConfidence * 100)}% (Threshold: 75%)
            </p>
          )}
        </div>

        {/* Add Invoice / Call Audio CTA */}
        <button
          type="button"
          onClick={onOpenUploadDrawer}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors inline-flex items-center gap-2"
        >
          <Upload className="w-4 h-4" />
          <span>
            {syncedInvoiceCount === 0
              ? 'Upload New Documents'
              : 'Add Invoice / Call Audio'}
          </span>
        </button>
      </div>

      {/* Clean Text Input Fallback (Zero pre-filled demo prompts) */}
      <form
        onSubmit={handleFormSubmit}
        className="pt-4 border-t border-slate-100 space-y-2"
      >
        <label
          htmlFor="text-fallback-input"
          className="block text-xs font-semibold text-slate-600"
        >
          Text Input Fallback (when microphone is unavailable in factory/office)
        </label>
        <div className="flex items-center gap-2">
          <input
            id="text-fallback-input"
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Type buyer name, invoice number, or voice confirmation ('Haan, bhej do')..."
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Investigate</span>
          </button>
        </div>
      </form>
    </section>
  );
};

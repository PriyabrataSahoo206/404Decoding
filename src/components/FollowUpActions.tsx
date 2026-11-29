import React, { useState } from 'react';
import { Send, Mail, Copy, Check, Mic, RotateCcw } from 'lucide-react';
import { VoiceRescueState } from '../types/invoice';

interface FollowUpActionsProps {
  voiceState: VoiceRescueState;
  isListeningConfirmation: boolean;
  editedDraft: string;
  onStartVoiceConfirmation: () => void;
  onDispatchWhatsApp: (message: string) => void;
  onDispatchEmail: (message: string) => void;
  onCancel: () => void;
}

export const FollowUpActions: React.FC<FollowUpActionsProps> = ({
  voiceState,
  isListeningConfirmation,
  editedDraft,
  onStartVoiceConfirmation,
  onDispatchWhatsApp,
  onDispatchEmail,
  onCancel,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(editedDraft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onStartVoiceConfirmation}
            aria-label="Listen for voice confirmation Haan bhej do or Cancel"
            className={`min-h-[44px] min-w-[44px] px-3.5 rounded-xl font-semibold text-xs flex items-center gap-2 transition-colors ${
              isListeningConfirmation
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>
              {isListeningConfirmation ? 'Listening Now...' : 'Voice Confirm'}
            </span>
          </button>
          <div className="text-xs">
            <p className="font-semibold text-emerald-400">
              {voiceState === 'Follow-up Sent'
                ? 'Follow-up Sent — Status Updated in LocalStorage'
                : 'Listening: say "Haan, bhej do" or "Cancel"'}
            </p>
            <p className="text-slate-400 mt-0.5">
              Or tap a dispatch action below to send via WhatsApp or Email
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => onDispatchWhatsApp(editedDraft)}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2"
        >
          <Send className="w-4 h-4" />
          <span>Send via WhatsApp</span>
        </button>

        <button
          type="button"
          onClick={() => onDispatchEmail(editedDraft)}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
        >
          <Mail className="w-4 h-4" />
          <span>Send via Email</span>
        </button>

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              <span>Copy</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-white text-xs font-medium transition-colors flex items-center justify-center gap-2"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Cancel</span>
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import { MessageSquare } from 'lucide-react';
import { TranscriptMessage } from '../types/invoice';

interface TranscriptFeedProps {
  messages: TranscriptMessage[];
  onClear: () => void;
}

export const TranscriptFeed: React.FC<TranscriptFeedProps> = ({
  messages,
  onClear,
}) => {
  return (
    <section
      id="transcript-log"
      aria-label="Live User and AI Transcript Bubbles"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Live Voice &amp; Investigation Transcript
          </h2>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            Clear Transcript
          </button>
        )}
      </div>

      {messages.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          No voice or text queries recorded in this session yet. Tap the microphone or type a query above to start an investigation.
        </p>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {messages.map((entry) => (
            <div
              key={entry.id}
              className={`flex flex-col ${
                entry.speaker === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div className="text-[11px] text-slate-400 mb-1 px-1">
                <span>
                  {entry.speaker === 'user' ? 'You' : 'MSME Payment Rescue'}
                </span>
                <span aria-hidden="true"> · </span>
                <span>{entry.language}</span>
                {typeof entry.confidence === 'number' && entry.confidence > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">
                      {Math.round(entry.confidence * 100)}% conf
                    </span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span className="font-mono">{entry.timestamp}</span>
              </div>
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  entry.speaker === 'user'
                    ? 'bg-slate-900 text-white'
                    : entry.isNoiseAlert
                    ? 'bg-amber-50 border border-amber-300 text-amber-950 font-medium'
                    : 'bg-slate-100 text-slate-900'
                }`}
              >
                {entry.text}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

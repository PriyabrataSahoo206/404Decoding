import React, { useState, useRef, useCallback } from 'react';
import {
  Upload,
  Volume2,
  VolumeX,
  AlertCircle,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import {
  InvestigationResponse,
  InvoiceRecord,
  LanguagePreset,
  TranscriptMessage,
  VOICE_RESCUE_STATES,
  VoiceRescueState,
} from './types/invoice';
import {
  loadInvoicesFromStorage,
  markFollowUpSentInStorage,
  saveInvoicesToStorage,
  upsertInvoiceInStorage,
} from './services/storageService';
import {
  investigateViaGemini,
  transcribeAudioViaGemini,
} from './services/geminiService';
import {
  investigateSavedRecords,
  matchInvoiceDocuments,
} from './ml/docMatcher';
import { computeWeightedPaymentRisk } from './ml/riskScoring';
import {
  DISPATCH_READY_SPEECH,
  evaluateVadAndConfidence,
  NOISE_RETRY_SPEECH,
} from './voice/vadNoiseGuard';
import {
  createMailtoDispatchUrl,
  createWhatsAppDispatchUrl,
  LANGUAGE_BCP47_MAP,
  parseVoiceConfirmationIntent,
  speakReplyWithSynthesis,
} from './voice/voiceAgent';
import { LanguageSelector } from './components/LanguageSelector';
import { VoiceMicButton } from './components/VoiceMicButton';
import { RescueSummaryCard } from './components/RescueSummaryCard';
import { UploadRecordsDrawer } from './components/UploadRecordsDrawer';
import { TranscriptFeed } from './components/TranscriptFeed';
import { SavedRecordsLedger } from './components/SavedRecordsLedger';

export default function App() {
  const [savedRecords, setSavedRecords] = useState<InvoiceRecord[]>(() =>
    loadInvoicesFromStorage()
  );
  const [selectedLanguage, setSelectedLanguage] =
    useState<LanguagePreset>('Hinglish');
  const [voiceState, setVoiceState] = useState<VoiceRescueState>('Idle');
  const [transcripts, setTranscripts] = useState<TranscriptMessage[]>([]);
  const [investigationResult, setInvestigationResult] =
    useState<InvestigationResponse | null>(null);

  const [isUploadDrawerOpen, setIsUploadDrawerOpen] = useState(false);
  const [targetRecordForUpload, setTargetRecordForUpload] =
    useState<InvoiceRecord | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isListeningConfirmation, setIsListeningConfirmation] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [lastConfidence, setLastConfidence] = useState<number | null>(null);
  const [systemAlert, setSystemAlert] = useState<string | null>(null);
  const [lastDispatchLink, setLastDispatchLink] = useState<{
    channel: 'WhatsApp' | 'Email';
    url: string;
    invoiceNumber: string;
  } | null>(null);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartTimeRef = useRef<number>(0);

  const appendTranscript = useCallback(
    (
      speaker: 'user' | 'assistant',
      text: string,
      options?: { confidence?: number; isNoiseAlert?: boolean }
    ) => {
      setTranscripts((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text,
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          language: selectedLanguage,
          confidence: options?.confidence,
          isNoiseAlert: options?.isNoiseAlert,
        },
      ]);
    },
    [selectedLanguage]
  );

  const speakAloud = useCallback(
    (text: string, onEnd?: () => void) => {
      speakReplyWithSynthesis({
        text,
        language: selectedLanguage,
        muted: voiceMuted,
        onFinish: onEnd,
      });
    },
    [selectedLanguage, voiceMuted]
  );

  /**
   * Step 5: Voice-Confirmed Real Dispatch (WhatsApp wa.me or Email mailto)
   */
  const executeRealDispatch = useCallback(
    (channel: 'WhatsApp' | 'Email', messageDraft: string) => {
      const matchedId = investigationResult?.matchedInvoiceId;
      const matchedRecord =
        savedRecords.find((r) => r.id === matchedId) || null;

      if (!matchedRecord) return;

      const dispatchUrl =
        channel === 'WhatsApp'
          ? createWhatsAppDispatchUrl(matchedRecord.buyerPhone, messageDraft)
          : createMailtoDispatchUrl({
              email: matchedRecord.buyerEmail,
              buyerName: matchedRecord.buyerName,
              invoiceNumber: matchedRecord.invoiceNumber,
              message: messageDraft,
            });

      const { updatedList } = markFollowUpSentInStorage({
        invoiceId: matchedRecord.id,
        channel,
        message: messageDraft,
        existingList: savedRecords,
      });

      setSavedRecords(updatedList);
      setVoiceState('Follow-up Sent');
      setIsListeningConfirmation(false);
      setLastDispatchLink({
        channel,
        url: dispatchUrl,
        invoiceNumber: matchedRecord.invoiceNumber,
      });

      appendTranscript('assistant', DISPATCH_READY_SPEECH);
      speakAloud(DISPATCH_READY_SPEECH);

      try {
        const anchor = document.createElement('a');
        anchor.href = dispatchUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      } catch {
        // Fallback dispatch button is displayed in banner
      }
    },
    [investigationResult, savedRecords, appendTranscript, speakAloud]
  );

  /**
   * Auto-listens for "Haan, bhej do", "Haan", "Send it", or "Nahi" / "Cancel"
   */
  const startVoiceConfirmationListener = useCallback(() => {
    const SpeechRec =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRec) return;

    try {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
      const rec = new SpeechRec();
      rec.lang = LANGUAGE_BCP47_MAP[selectedLanguage] || 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      setIsListeningConfirmation(true);

      rec.onresult = (event: any) => {
        const spoken = event.results?.[0]?.[0]?.transcript || '';
        const conf = event.results?.[0]?.[0]?.confidence ?? 0.9;
        setIsListeningConfirmation(false);
        if (!spoken.trim()) return;

        appendTranscript('user', spoken, { confidence: conf });
        const intent = parseVoiceConfirmationIntent(spoken);
        if (intent === 'confirm') {
          executeRealDispatch(
            'WhatsApp',
            investigationResult?.followUpDraft || ''
          );
        } else if (intent === 'cancel') {
          appendTranscript(
            'assistant',
            'Follow-up cancel kar diya gaya hai. Wapas Idle state par.'
          );
          speakAloud('Follow-up cancel kar diya gaya hai.');
          setVoiceState('Idle');
        }
      };

      rec.onerror = () => setIsListeningConfirmation(false);
      rec.onend = () => setIsListeningConfirmation(false);

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListeningConfirmation(false);
    }
  }, [
    selectedLanguage,
    appendTranscript,
    executeRealDispatch,
    investigationResult,
    speakAloud,
  ]);

  /**
   * Step 2 & Step 3: VAD / Confidence Check (<0.75) + ML & Gemini Cross-Document Investigation
   */
  const processQuery = useCallback(
    async (params: {
      transcript: string;
      confidence?: number;
      durationMs?: number;
    }) => {
      setSystemAlert(null);

      // Step 5 voice confirmation shortcut if awaiting confirmation
      if (
        voiceState === 'Awaiting Confirmation' &&
        investigationResult?.matchStatus === 'matched'
      ) {
        const intent = parseVoiceConfirmationIntent(params.transcript);
        if (intent === 'confirm') {
          appendTranscript('user', params.transcript, {
            confidence: params.confidence,
          });
          executeRealDispatch('WhatsApp', investigationResult.followUpDraft);
          return;
        }
        if (intent === 'cancel') {
          appendTranscript('user', params.transcript, {
            confidence: params.confidence,
          });
          appendTranscript(
            'assistant',
            'Follow-up abort kar diya gaya hai. Wapas Idle state par.'
          );
          speakAloud('Follow-up abort kar diya gaya hai.');
          setVoiceState('Idle');
          return;
        }
      }

      // Step 2: VAD & Confidence (< 0.75) Noise Guard
      const vadCheck = evaluateVadAndConfidence(params);
      setLastConfidence(vadCheck.effectiveConfidence);

      if (!vadCheck.isClear) {
        if (params.transcript.trim()) {
          appendTranscript('user', params.transcript.trim(), {
            confidence: vadCheck.effectiveConfidence,
          });
        }
        appendTranscript('assistant', NOISE_RETRY_SPEECH, {
          isNoiseAlert: true,
        });
        setVoiceState('Speaking');
        speakAloud(NOISE_RETRY_SPEECH, () => {
          setVoiceState('Idle');
        });
        return;
      }

      const cleanQuery = vadCheck.cleanedTranscript;
      appendTranscript('user', cleanQuery, {
        confidence: vadCheck.effectiveConfidence,
      });
      setVoiceState('Investigating');

      try {
        const geminiRes = await investigateViaGemini({
          userQuery: cleanQuery,
          selectedLanguage,
          savedInvoicesFromLocalStorage: savedRecords,
        });

        let finalResult: InvestigationResponse = geminiRes;
        const matchedRecord = savedRecords.find(
          (r) => r.id === geminiRes.matchedInvoiceId
        );

        if (matchedRecord && geminiRes.matchStatus === 'matched') {
          const mlRisk = computeWeightedPaymentRisk(matchedRecord);
          const groundTruthChecklist = matchInvoiceDocuments(matchedRecord);
          finalResult = {
            ...geminiRes,
            riskScore: mlRisk.riskScore,
            delayRisk: mlRisk.delayRisk,
            exactEvidenceGaps: mlRisk.exactEvidenceGaps,
            evidenceChecklist:
              geminiRes.evidenceChecklist &&
              geminiRes.evidenceChecklist.length > 0
                ? geminiRes.evidenceChecklist
                : groundTruthChecklist,
          };
        }

        setInvestigationResult(finalResult);
        appendTranscript('assistant', finalResult.spokenReply);
        setVoiceState('Speaking');

        speakAloud(finalResult.spokenReply, () => {
          if (finalResult.matchStatus === 'matched') {
            setVoiceState('Awaiting Confirmation');
            startVoiceConfirmationListener();
          } else {
            setVoiceState('Idle');
          }
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg &&
          !msg.includes('aborted') &&
          !msg.includes('AbortError') &&
          (msg.includes('GEMINI_API_KEY') ||
            msg.includes('API_KEY') ||
            msg.includes('PERMISSION_DENIED'))
        ) {
          setSystemAlert(msg);
        }

        const localAudit = investigateSavedRecords({
          userQuery: cleanQuery,
          selectedLanguage,
          savedRecords,
        });
        setInvestigationResult(localAudit);
        appendTranscript('assistant', localAudit.spokenReply);
        setVoiceState('Speaking');
        speakAloud(localAudit.spokenReply, () => {
          if (localAudit.matchStatus === 'matched') {
            setVoiceState('Awaiting Confirmation');
          } else {
            setVoiceState('Idle');
          }
        });
      }
    },
    [
      voiceState,
      investigationResult,
      appendTranscript,
      executeRealDispatch,
      speakAloud,
      selectedLanguage,
      savedRecords,
      startVoiceConfirmationListener,
    ]
  );

  /**
   * Step 1 -> Step 2: Real Microphone Capture (SpeechRecognition + MediaRecorder fallback)
   */
  const handleToggleVoiceCapture = async () => {
    setSystemAlert(null);

    if (isRecording) {
      setIsRecording(false);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    setVoiceState('Listening');
    setIsRecording(true);
    recordStartTimeRef.current = Date.now();

    const SpeechRec =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const recognition = new SpeechRec();
        recognition.lang = LANGUAGE_BCP47_MAP[selectedLanguage] || 'en-IN';
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        let handled = false;

        recognition.onresult = (event: any) => {
          handled = true;
          setIsRecording(false);
          const transcript = event.results?.[0]?.[0]?.transcript || '';
          const confidence = event.results?.[0]?.[0]?.confidence ?? 0.88;
          const durationMs = Date.now() - recordStartTimeRef.current;
          processQuery({ transcript, confidence, durationMs });
        };

        recognition.onerror = (event: any) => {
          setIsRecording(false);
          if (
            event.error === 'not-allowed' ||
            event.error === 'service-not-allowed'
          ) {
            setSystemAlert(
              'Microphone permission was denied. Please enable microphone access in your browser settings or use the text query fallback below.'
            );
            setVoiceState('Idle');
          } else if (event.error === 'no-speech') {
            handled = true;
            processQuery({ transcript: '', confidence: 0, durationMs: 0 });
          } else {
            setVoiceState('Idle');
          }
        };

        recognition.onend = () => {
          setIsRecording(false);
          if (!handled) {
            processQuery({
              transcript: '',
              confidence: 0,
              durationMs: Date.now() - recordStartTimeRef.current,
            });
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
        return;
      } catch {
        // Fall through to MediaRecorder Web Audio API capture
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      navigator.mediaDevices.getUserMedia
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const durationMs = Date.now() - recordStartTimeRef.current;
          const blob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });

          if (blob.size < 200) {
            processQuery({ transcript: '', confidence: 0, durationMs });
            return;
          }

          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64Result = String(reader.result || '');
            const base64Audio = base64Result.includes(',')
              ? base64Result.split(',')[1]
              : base64Result;

            try {
              const data = await transcribeAudioViaGemini({
                base64Audio,
                mimeType: blob.type || 'audio/webm',
                selectedLanguage,
              });
              processQuery({
                transcript: data.transcript || '',
                confidence: data.confidence ?? 0.9,
                durationMs,
              });
            } catch (err: unknown) {
              setSystemAlert(
                err instanceof Error
                  ? err.message
                  : 'Could not transcribe audio clip.'
              );
              setVoiceState('Idle');
            }
          };
          reader.readAsDataURL(blob);
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
      } catch {
        setIsRecording(false);
        setVoiceState('Idle');
        setSystemAlert(
          'Microphone unavailable or permission denied. Please grant microphone permission or use the text input fallback below.'
        );
      }
    } else {
      setIsRecording(false);
      setVoiceState('Idle');
      setSystemAlert(
        'Voice microphone API is unavailable in this browser environment. Please use the text input fallback below.'
      );
    }
  };

  const handleSaveRecord = (newOrUpdated: InvoiceRecord) => {
    const updatedList = upsertInvoiceInStorage(newOrUpdated, savedRecords);
    setSavedRecords(updatedList);

    if (
      investigationResult &&
      investigationResult.matchedInvoiceId === newOrUpdated.id
    ) {
      const refreshed = investigateSavedRecords({
        userQuery: `${newOrUpdated.buyerName} ${newOrUpdated.invoiceNumber}`,
        selectedLanguage,
        savedRecords: [newOrUpdated],
      });
      setInvestigationResult(refreshed);
    }
  };

  const handleDeleteRecord = (id: string) => {
    const next = savedRecords.filter((r) => r.id !== id);
    saveInvoicesToStorage(next);
    setSavedRecords(next);
    if (investigationResult?.matchedInvoiceId === id) {
      setInvestigationResult(null);
      setVoiceState('Idle');
    }
  };

  const handleDirectInvestigateRecord = (record: InvoiceRecord) => {
    processQuery({
      transcript: `${record.buyerName} invoice ${record.invoiceNumber} payment status check`,
      confidence: 0.99,
      durationMs: 2000,
    });
  };

  const matchedRecord =
    savedRecords.find((r) => r.id === investigationResult?.matchedInvoiceId) ||
    null;

  const ambiguousCandidates = investigationResult?.ambiguousCandidateIds
    ? savedRecords.filter((r) =>
        investigationResult.ambiguousCandidateIds?.includes(r.id)
      )
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-4 sm:px-8 py-3.5 bg-white/95 backdrop-blur-md border-b border-slate-200">
        {/* Zone 1: Brand Title, One Line */}
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          MSME Payment Rescue
        </a>

        {/* Zone 2: Concise Single-Line Navigation Links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <a
            href="#voice-investigator"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Voice Investigator
          </a>
          <a
            href="#investigation-summary"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Evidence Audit
          </a>
          <a
            href="#synced-records"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Synced Records
          </a>
          <a
            href="#transcript-log"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Transcript Log
          </a>
        </nav>

        {/* Zone 3: 1 Primary Action Button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              setTargetRecordForUpload(null);
              setIsUploadDrawerOpen(true);
            }}
            className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 shadow-sm"
          >
            <Upload className="w-4 h-4" />
            <span>Add Records</span>
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main
        id="top"
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-6"
      >
        {/* Top Toolbar: LanguageSelector & Visible 6-State Machine Pipeline */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <LanguageSelector
              selectedLanguage={selectedLanguage}
              onSelectLanguage={setSelectedLanguage}
            />

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {savedRecords.length}{' '}
                {savedRecords.length === 1
                  ? 'Invoice Synced'
                  : 'Invoices Synced'}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!voiceMuted && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                  setVoiceMuted((prev) => !prev);
                }}
                aria-label={
                  voiceMuted ? 'Unmute spoken reply' : 'Mute spoken reply'
                }
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {voiceMuted ? (
                  <>
                    <VolumeX className="w-4 h-4 text-slate-500" />
                    <span>Voice Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-emerald-600" />
                    <span>Voice Output Active</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Visible 6-State Pipeline: Idle -> Listening -> Investigating -> Speaking -> Awaiting Confirmation -> Follow-up Sent */}
          <div
            aria-label="Investigation State Machine Pipeline"
            className="pt-3 border-t border-slate-100 overflow-x-auto"
          >
            <div className="flex items-center gap-1.5 min-w-max">
              {VOICE_RESCUE_STATES.map((s, idx) => {
                const isCurrent = voiceState === s;
                const currentIdx = VOICE_RESCUE_STATES.indexOf(voiceState);
                const isPast = idx < currentIdx;

                return (
                  <React.Fragment key={s}>
                    <div
                      data-state-active={isCurrent ? 'true' : 'false'}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                        isCurrent
                          ? 'bg-slate-900 text-white'
                          : isPast
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <span>{s}</span>
                    </div>
                    {idx < VOICE_RESCUE_STATES.length - 1 && (
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>

        {/* System / API / Microphone Error Alert Banner */}
        {systemAlert && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-sm flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">System Notice</p>
                <p className="text-xs text-amber-900 mt-0.5">{systemAlert}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSystemAlert(null)}
              className="text-xs font-semibold text-amber-900 underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Dispatched Follow-up Action Banner */}
        {lastDispatchLink && (
          <div
            role="status"
            className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-bold text-sm">{DISPATCH_READY_SPEECH}</p>
                <p className="text-emerald-800 mt-0.5">
                  Invoice {lastDispatchLink.invoiceNumber} status updated to{' '}
                  <strong>Follow-up Sent</strong> in localStorage.
                </p>
              </div>
            </div>
            <a
              href={lastDispatchLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Open {lastDispatchLink.channel} Dispatch</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* Responsive Mobile-First & Multi-Column Desktop Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left / Primary Column (7 cols): VoiceMicButton + RescueSummaryCard + TranscriptFeed */}
          <div className="lg:col-span-7 space-y-6">
            {investigationResult && (
              <div id="investigation-summary">
                <RescueSummaryCard
                  result={investigationResult}
                  matchedRecord={matchedRecord}
                  ambiguousCandidates={ambiguousCandidates}
                  voiceState={voiceState}
                  isListeningConfirmation={isListeningConfirmation}
                  onStartVoiceConfirmation={startVoiceConfirmationListener}
                  onDispatchWhatsApp={(draft) =>
                    executeRealDispatch('WhatsApp', draft)
                  }
                  onDispatchEmail={(draft) =>
                    executeRealDispatch('Email', draft)
                  }
                  onCancelInvestigation={() => {
                    appendTranscript(
                      'assistant',
                      'Investigation cancelled. Returned to Idle state.'
                    );
                    setInvestigationResult(null);
                    setVoiceState('Idle');
                  }}
                  onUploadMissingDocument={(target) => {
                    setTargetRecordForUpload(target);
                    setIsUploadDrawerOpen(true);
                  }}
                  onSelectAmbiguousCandidate={(cand) =>
                    handleDirectInvestigateRecord(cand)
                  }
                  onReplaySpeech={(text) => speakAloud(text)}
                />
              </div>
            )}

            <VoiceMicButton
              voiceState={voiceState}
              isRecording={isRecording}
              selectedLanguage={selectedLanguage}
              syncedInvoiceCount={savedRecords.length}
              lastConfidence={lastConfidence}
              onToggleMic={handleToggleVoiceCapture}
              onOpenUploadDrawer={() => {
                setTargetRecordForUpload(null);
                setIsUploadDrawerOpen(true);
              }}
              onSubmitTextFallback={(query) =>
                processQuery({
                  transcript: query,
                  confidence: 0.98,
                  durationMs: 2000,
                })
              }
            />

            <TranscriptFeed
              messages={transcripts}
              onClear={() => setTranscripts([])}
            />
          </div>

          {/* Right / Secondary Column (5 cols): Synced Invoice Cases Ledger */}
          <div id="synced-records" className="lg:col-span-5 space-y-6">
            <SavedRecordsLedger
              invoices={savedRecords}
              activeInvoiceId={investigationResult?.matchedInvoiceId || null}
              onInvestigateCase={handleDirectInvestigateRecord}
              onAttachMissingDoc={(invoice) => {
                setTargetRecordForUpload(invoice);
                setIsUploadDrawerOpen(true);
              }}
              onDeleteCase={handleDeleteRecord}
              onOpenAddNew={() => {
                setTargetRecordForUpload(null);
                setIsUploadDrawerOpen(true);
              }}
            />
          </div>
        </div>
      </main>

      {/* UploadRecordsDrawer (Real PDFs/Images + Buyer Call Audio Excuse Analyzer) */}
      {isUploadDrawerOpen && (
        <UploadRecordsDrawer
          isOpen={isUploadDrawerOpen}
          selectedLanguage={selectedLanguage}
          onClose={() => {
            setIsUploadDrawerOpen(false);
            setTargetRecordForUpload(null);
          }}
          onSaveRecord={handleSaveRecord}
          targetExistingRecord={targetRecordForUpload}
        />
      )}
    </div>
  );
}

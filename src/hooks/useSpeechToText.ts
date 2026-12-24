import { useCallback, useEffect, useRef, useState } from "react";

export type SpeechLang = "en-US" | "id-ID";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type AndroidSpeechBridge = {
  isVoiceInputAvailable?: () => boolean;
  startVoiceInput?: (lang: string) => void;
  stopVoiceInput?: () => void;
  cancelVoiceInput?: () => void;
};

type AndroidSpeechEvent = {
  type: "ready" | "rms" | "processing" | "partial" | "final" | "error" | "end";
  text?: string;
  error?: string;
  level?: number;
};

function getAndroidSpeechBridge(): AndroidSpeechBridge | null {
  if (typeof window === "undefined") return null;
  const b = (window as unknown as { __TRIDENT_ANDROID__?: AndroidSpeechBridge })
    .__TRIDENT_ANDROID__;
  if (b && typeof b.startVoiceInput === "function") return b;
  return null;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mapSpeechError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied. Allow mic access in device settings.";
    case "no-speech":
      return "No speech detected. Please try again.";
    case "audio-capture":
      return "No microphone found or mic is in use.";
    case "network":
      return "Speech service unavailable. Check internet or offline voice pack.";
    case "language-not-supported":
      return "Selected voice language is not supported on this device.";
    case "aborted":
      return "";
    default:
      return "Voice input failed. Please try again.";
  }
}

export interface UseSpeechToTextOptions {
  initialLang?: SpeechLang;
  onFinalTranscript?: (text: string) => void;
}

export interface UseSpeechToTextResult {
  isSupported: boolean;
  isListening: boolean;
  isProcessing: boolean;
  audioLevel: number;
  transcript: string;
  error: string | null;
  lang: SpeechLang;
  setLang: (next: SpeechLang) => void;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  clearError: () => void;
}

export function useSpeechToText(
  options: UseSpeechToTextOptions = {},
): UseSpeechToTextResult {
  const { initialLang = "en-US", onFinalTranscript } = options;
  const [lang, setLang] = useState<SpeechLang>(initialLang);
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const androidBridge = getAndroidSpeechBridge();
  const isSupported = Boolean(
    androidBridge || getSpeechRecognitionCtor(),
  );

  // Wire native Android SpeechRecognizer events
  useEffect(() => {
    if (!androidBridge) return;
    const win = window as unknown as {
      __onAndroidSpeechEvent?: (ev: AndroidSpeechEvent) => void;
    };
    win.__onAndroidSpeechEvent = (ev) => {
      if (!ev) return;
      if (ev.type === "ready") {
        setIsListening(true);
        setIsProcessing(false);
        setError(null);
      } else if (ev.type === "rms") {
        const nextLevel =
          typeof ev.level === "number" && Number.isFinite(ev.level)
            ? Math.max(0, Math.min(1, ev.level))
            : 0;
        setAudioLevel(nextLevel);
      } else if (ev.type === "processing") {
        setIsListening(false);
        setIsProcessing(true);
        setAudioLevel(0);
      } else if (ev.type === "partial") {
        if (ev.text) setTranscript(ev.text);
      } else if (ev.type === "final") {
        if (ev.text) {
          setTranscript(ev.text);
          onFinalRef.current?.(ev.text);
        }
        setIsListening(false);
        setIsProcessing(false);
        setAudioLevel(0);
      } else if (ev.type === "error") {
        setError(ev.error || "Voice input failed. Please try again.");
        setIsListening(false);
        setIsProcessing(false);
        setAudioLevel(0);
      } else if (ev.type === "end") {
        setIsListening(false);
        setIsProcessing(false);
        setAudioLevel(0);
      }
    };
    return () => {
      delete win.__onAndroidSpeechEvent;
    };
  }, [androidBridge]);

  const stop = useCallback(() => {
    const bridge = getAndroidSpeechBridge();
    if (bridge?.stopVoiceInput) {
      try {
        setIsProcessing(true);
        setIsListening(false);
        setAudioLevel(0);
        bridge.stopVoiceInput();
      } catch {
        setIsListening(false);
        setIsProcessing(false);
      }
      return;
    }

    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    }
    setIsListening(false);
    setIsProcessing(false);
    setAudioLevel(0);
  }, []);

  const cancel = useCallback(() => {
    const bridge = getAndroidSpeechBridge();
    if (bridge?.cancelVoiceInput) {
      try {
        bridge.cancelVoiceInput();
      } catch {
        // Ignore
      }
    } else if (bridge?.stopVoiceInput) {
      try {
        bridge.stopVoiceInput();
      } catch {
        // Ignore
      }
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setIsProcessing(false);
    setAudioLevel(0);
  }, []);

  const start = useCallback(() => {
    setError(null);
    setTranscript("");
    setAudioLevel(0);
    setIsProcessing(false);

    const bridge = getAndroidSpeechBridge();
    if (bridge?.startVoiceInput) {
      try {
        setIsListening(true);
        bridge.startVoiceInput(lang);
      } catch {
        setError("Could not start microphone. Please try again.");
        setIsListening(false);
      }
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError("Voice input is not supported in this browser/WebView.");
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => setIsListening(true);

      rec.onresult = (ev) => {
        let combined = "";
        let finalText = "";
        for (let i = 0; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res[0]?.transcript ?? "";
          combined += text;
          if (res.isFinal) finalText += text;
        }
        setTranscript(combined.trim());
        if (finalText.trim()) {
          onFinalRef.current?.(finalText.trim());
        }
      };

      rec.onerror = (ev) => {
        const msg = mapSpeechError(ev.error);
        if (msg) setError(msg);
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setError("Could not start microphone. Please try again.");
      setIsListening(false);
    }
  }, [lang]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    return () => {
      const bridge = getAndroidSpeechBridge();
      if (bridge?.stopVoiceInput) {
        try {
          bridge.stopVoiceInput();
        } catch {
          // Ignore
        }
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    isProcessing,
    audioLevel,
    transcript,
    error,
    lang,
    setLang,
    start,
    stop,
    cancel,
    clearError,
  };
}

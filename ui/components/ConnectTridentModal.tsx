import React from "react";
import { Cable, CheckCircle2, Loader2, PlugZap, Power, RefreshCw, Sparkles, X } from "lucide-react";
import { ClassifiedConnectionError } from "@device/index";
import { useEditorStore } from "@ui/store/useEditorStore";

interface ConnectTridentModalProps {
  open: boolean;
  usbDetected: boolean;
  detectedPortName: string | null;
  connecting: boolean;
  syncing: boolean;
  reconnecting?: boolean;
  wasDisconnected?: boolean;
  connectedToHardware: boolean;
  errorInfo: ClassifiedConnectionError | null;
  onConnect: () => void;
  onRescan: () => void;
  onDismiss: () => void;
}

export const ConnectTridentModal: React.FC<ConnectTridentModalProps> = ({
  open,
  usbDetected,
  detectedPortName,
  connecting,
  syncing,
  reconnecting = false,
  wasDisconnected = false,
  connectedToHardware,
  errorInfo,
  onConnect,
  onRescan,
  onDismiss,
}) => {
  const isId = useEditorStore((s) => s.language === "id");
  if (!open) return null;

  const isBusy = connecting || syncing;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect your NUX Trident"
      data-testid="connect-trident-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-[#090B16]/90 backdrop-blur-md select-none"
    >
      <div className="relative w-full max-w-xl max-h-[88dvh] flex flex-col overflow-hidden rounded-2xl border border-rose-500/25 bg-[#0A0D19] shadow-[0_36px_110px_rgba(0,0,0,0.92)]">
        {/* Studio Dark Atmospheric Wallpaper + Modern Red-on-Top & Blue Studio Glow */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center opacity-22 pointer-events-none scale-105"
          style={{ backgroundImage: "url('/studio-art/rock.webp')" }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(circle at 50% 0%, rgba(225, 29, 72, 0.36), transparent 48%), radial-gradient(circle at 18% 28%, rgba(37, 99, 235, 0.32), transparent 52%), radial-gradient(circle at 84% 78%, rgba(225, 29, 72, 0.26), transparent 52%), linear-gradient(165deg, rgba(18,9,22,0.82) 0%, rgba(9,13,26,0.92) 52%, rgba(22,10,20,0.97) 100%)",
          }}
        />
        {/* Subtle studio grille texture */}
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.7) 1px, transparent 1px)",
            backgroundSize: "14px 14px",
          }}
        />

        {/* Top Header */}
        <div className="relative z-10 px-6 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-rose-500/25 via-purple-500/15 to-blue-500/20 border border-rose-400/35 flex items-center justify-center shadow-[0_0_24px_rgba(225,29,72,0.28)]">
              <img
                src="/trident-logo.png"
                alt="Trident Tweaker"
                className="w-7 h-7 object-contain drop-shadow-[0_0_10px_rgba(244,63,94,0.55)]"
              />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/30 text-[10px] font-mono uppercase tracking-widest text-rose-200 mb-1">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                Studio Hardware Link
              </div>
              <h2 className="text-lg font-bold tracking-tight text-[#F8FAFC]">
                {wasDisconnected && !usbDetected
                  ? isId
                    ? "Kabel USB Terputus"
                    : "USB Cable Disconnected"
                  : isId
                    ? "Hubungkan Perangkat Anda"
                    : "Connect Your Device"}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {wasDisconnected && !usbDetected
                  ? isId
                    ? "Colokkan kembali kabel USB-C OTG untuk menyambung ulang. Perubahan yang belum di-Save tetap tersimpan."
                    : "Plug your USB-C OTG cable back in to reconnect. Unsaved edits are preserved."
                  : isId
                    ? "Hubungkan NUX Trident lewat USB atau USB-C OTG untuk kontrol tone dua arah secara langsung."
                    : "Plug in your NUX Trident over USB or USB-C OTG for live two-way tone control."}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close connect dialog"
            onClick={onDismiss}
            className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Studio Dark Rig Illustration: Glowing Tube Stack + Workstation -> USB/OTG -> NUX Trident */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto">
        <div className="px-4 sm:px-6 py-2">
          <div className="relative rounded-xl bg-[#070A10]/88 border border-white/[0.09] p-4 overflow-hidden shadow-inner">
            <div
              aria-hidden="true"
              className="absolute -top-12 left-1/2 -translate-x-1/2 w-72 h-28 rounded-full bg-amber-500/15 blur-2xl pointer-events-none"
            />
            <svg
              viewBox="0 0 480 164"
              className="w-full h-auto"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="studioFloor" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#111622" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#07090E" stopOpacity="0.95" />
                </linearGradient>
                <linearGradient id="tridentChassis" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#2C3342" />
                  <stop offset="55%" stopColor="#1A202B" />
                  <stop offset="100%" stopColor="#10141C" />
                </linearGradient>
                <linearGradient id="usbSignalGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor={usbDetected ? "#10B981" : "#38BDF8"} />
                  <stop offset="50%" stopColor={usbDetected ? "#34D399" : "#F59E0B"} />
                  <stop offset="100%" stopColor={usbDetected ? "#10B981" : "#FB923C"} />
                </linearGradient>
                <radialGradient id="tubeWarmGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Studio Floor Plane */}
              <rect x="0" y="122" width="480" height="42" fill="url(#studioFloor)" />
              <line x1="16" y1="122" x2="464" y2="122" stroke="#1E293B" strokeWidth="1" />

              {/* Background Studio Tube Amp Head + 4x12 Cab Silhouette */}
              <g opacity="0.62">
                {/* 4x12 Cabinet */}
                <rect x="192" y="48" width="96" height="74" rx="5" fill="#0D1119" stroke="#242C3A" strokeWidth="1.2" />
                <circle cx="219" cy="70" r="14" fill="#131924" stroke="#1E2634" />
                <circle cx="261" cy="70" r="14" fill="#131924" stroke="#1E2634" />
                <circle cx="219" cy="101" r="14" fill="#131924" stroke="#1E2634" />
                <circle cx="261" cy="101" r="14" fill="#131924" stroke="#1E2634" />
                {/* Amp Head with Glowing Tubes */}
                <rect x="198" y="18" width="84" height="28" rx="4" fill="#121722" stroke="#2E3748" strokeWidth="1.2" />
                <ellipse cx="240" cy="31" rx="34" ry="14" fill="url(#tubeWarmGlow)" />
                <rect x="208" y="24" width="64" height="13" rx="2" fill="#090C12" stroke="#334155" strokeWidth="0.8" />
                {[218, 229, 240, 251, 262].map((tx) => (
                  <g key={tx}>
                    <rect x={tx - 2.5} y="26" width="5" height="9" rx="2" fill="#F59E0B" fillOpacity="0.45" />
                    <line x1={tx} y1="28" x2={tx} y2="34" stroke="#FDE68A" strokeWidth="1.2" />
                  </g>
                ))}
              </g>

              {/* Left: Studio Workstation / Tablet Display */}
              <g>
                <rect
                  x="22"
                  y="36"
                  width="118"
                  height="80"
                  rx="9"
                  fill="#171C26"
                  stroke="#3B475C"
                  strokeWidth="1.8"
                />
                <rect x="30" y="44" width="102" height="64" rx="5" fill="#0B0F17" />
                {/* Mini Editor UI preview inside screen */}
                <rect x="36" y="50" width="90" height="8" rx="2" fill="#161D2A" />
                <circle cx="42" cy="54" r="2" fill="#F59E0B" />
                <rect x="48" y="52.5" width="34" height="3" rx="1.5" fill="#94A3B8" fillOpacity="0.6" />
                {/* Mini signal chain */}
                {[42, 55, 68, 81, 94, 107, 120].map((sx, i) => (
                  <rect
                    key={sx}
                    x={sx - 4}
                    y="64"
                    width="8"
                    height="6"
                    rx="1.5"
                    fill={i === 2 ? "#F59E0B" : i === 3 ? "#38BDF8" : "#1E293B"}
                    fillOpacity={i === 2 || i === 3 ? "0.9" : "0.8"}
                  />
                ))}
                {/* Mini amp faceplate */}
                <rect x="36" y="75" width="90" height="27" rx="3" fill="#131924" stroke="#283244" strokeWidth="0.8" />
                {[49, 66, 83, 100, 115].map((kx) => (
                  <circle key={kx} cx={kx} cy="89" r="4.8" fill="#0B0E14" stroke="#F59E0B" strokeOpacity="0.65" strokeWidth="1" />
                ))}
                {/* Stand base */}
                <path d="M 66 116 L 96 116 L 104 124 L 58 124 Z" fill="#232B3A" />
              </g>

              {/* Center: Glowing USB / OTG Signal Cable */}
              <g>
                <path
                  d="M 140 88 C 175 88, 185 136, 232 136 C 266 136, 268 92, 294 92"
                  fill="none"
                  stroke="url(#usbSignalGrad)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={isBusy || !usbDetected ? "7 5" : undefined}
                />
                <rect
                  x="198"
                  y="125"
                  width="50"
                  height="20"
                  rx="5"
                  fill="#131924"
                  stroke={usbDetected ? "#10B981" : "#475569"}
                  strokeWidth="1.2"
                />
                <text
                  x="223"
                  y="138"
                  textAnchor="middle"
                  fill={usbDetected ? "#6EE7B7" : "#E2E8F0"}
                  fontSize="8"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  USB MIDI
                </text>
              </g>

              {/* Right: NUX Trident Floorboard Hardware Unit */}
              <g>
                <rect
                  x="294"
                  y="40"
                  width="166"
                  height="88"
                  rx="9"
                  fill="url(#tridentChassis)"
                  stroke={usbDetected || connectedToHardware ? "#10B981" : "#526079"}
                  strokeWidth="2"
                />
                {/* Top metallic trim bar */}
                <rect x="302" y="46" width="150" height="4" rx="2" fill="#3B4559" fillOpacity="0.6" />

                {/* Trident OLED Screen */}
                <rect x="306" y="55" width="58" height="26" rx="3.5" fill="#070A10" stroke="#334155" strokeWidth="1.1" />
                <text x="335" y="67" textAnchor="middle" fill="#F59E0B" fontSize="7.5" fontFamily="monospace" fontWeight="bold">
                  01A STUDIO
                </text>
                <text x="335" y="76" textAnchor="middle" fill="#38BDF8" fontSize="6" fontFamily="monospace">
                  TRIDENT
                </text>

                {/* Physical Amp Knobs */}
                {[378, 396, 414, 432, 448].map((cx) => (
                  <g key={cx}>
                    <circle cx={cx} cy="64" r="6" fill="#0E121A" stroke="#94A3B8" strokeWidth="1.1" />
                    <line x1={cx} y1="59.5" x2={cx} y2="64" stroke="#F8FAFC" strokeWidth="1.3" strokeLinecap="round" />
                  </g>
                ))}

                {/* 10 Block Status LEDs */}
                {[310, 324, 338, 352, 366, 380, 394, 408, 422, 436].map((lx, idx) => (
                  <circle
                    key={lx}
                    cx={lx}
                    cy="91"
                    r="2"
                    fill={
                      usbDetected || connectedToHardware
                        ? idx === 4
                          ? "#F59E0B"
                          : idx === 5 || idx === 8 || idx === 9
                            ? "#10B981"
                            : "#38BDF8"
                        : idx === 4
                          ? "#F59E0B"
                          : "#334155"
                    }
                  />
                ))}

                {/* Metal Footswitches */}
                {[315, 346, 377, 408, 439].map((fx) => (
                  <g key={fx}>
                    <circle cx={fx} cy="111" r="6.8" fill="#1E2532" stroke="#CBD5E1" strokeWidth="1.2" />
                    <circle cx={fx} cy="111" r="3" fill="#0F141D" />
                  </g>
                ))}
              </g>
            </svg>

            {/* Live Status Pill */}
            <div className="mt-2 flex items-center justify-center">
              {isBusy ? (
                <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-xs font-medium text-sky-200">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                  <span>{connecting ? "Connecting to NUX Trident..." : "Syncing presets & User IRs..."}</span>
                </span>
              ) : usbDetected ? (
                <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-xs font-medium text-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Device Ready: {detectedPortName ?? "NUX Trident USB MIDI"}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/12 border border-amber-400/30 text-xs font-medium text-amber-200">
                  <Cable className="w-3.5 h-3.5 text-amber-400" />
                  <span>{wasDisconnected || reconnecting ? "Cable disconnected. Waiting to reconnect..." : "Waiting for NUX Trident USB connection..."}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Checklist, Error Hint & Actions */}
        <div className="relative z-10 px-6 pb-5 pt-2 space-y-3.5 text-xs">
          {errorInfo && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 space-y-0.5">
              <div className="font-semibold">{errorInfo.title}</div>
              <div className="text-[11px] text-rose-200/85">{errorInfo.hint}</div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] space-y-1">
              <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                <Power className="w-3.5 h-3.5" />
                <span>1. Power On Unit</span>
              </div>
              <div className="text-[#94A3B8] leading-relaxed">
                Switch on your NUX Trident and wait until the main screen finishes booting.
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] space-y-1">
              <div className="font-semibold text-sky-300 flex items-center gap-1.5">
                <Cable className="w-3.5 h-3.5" />
                <span>2. Plug USB / OTG</span>
              </div>
              <div className="text-[#94A3B8] leading-relaxed">
                Connect the USB-C cable directly (or via OTG adapter on mobile/tablet).
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] space-y-1">
              <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <PlugZap className="w-3.5 h-3.5" />
                <span>3. Connect &amp; Sync</span>
              </div>
              <div className="text-[#94A3B8] leading-relaxed">
                Click Connect below to load your live active preset, 96 slots, and User IRs.
              </div>
            </div>
          </div>
        </div>
        </div>

        <div className="relative z-10 shrink-0 px-4 sm:px-6 py-3 border-t border-white/[0.08] bg-[#090C12]/95 flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              data-testid="connect-modal-dismiss-btn"
              onClick={onDismiss}
              className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[#CBD5E1] font-medium transition-colors"
            >
              {isId ? "Mode Offline" : "Explore Offline"}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="connect-modal-scan-btn"
                onClick={onRescan}
                disabled={isBusy}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#171D28] hover:bg-[#212938] border border-white/[0.12] text-[#E2E8F0] font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? "animate-spin" : ""}`} />
                <span>Scan USB</span>
              </button>

              <button
                type="button"
                data-testid="connect-modal-primary-btn"
                onClick={onConnect}
                disabled={isBusy}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-[#0B0E14] font-bold flex items-center gap-1.5 shadow-[0_8px_24px_rgba(245,158,11,0.28)] transition-all disabled:opacity-50"
              >
                {usbDetected ? <PlugZap className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                <span>
                  {usbDetected
                    ? isId
                      ? "Hubungkan & Sync"
                      : "Connect & Sync"
                    : isId
                      ? "Hubungkan Perangkat"
                      : "Connect Device"}
                </span>
              </button>
            </div>
          </div>
      </div>
    </div>
  );
};

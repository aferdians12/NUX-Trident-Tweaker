import React, { useState } from "react";
import { Terminal, Trash2, AlertTriangle, X, Copy, Check, Download } from "lucide-react";
import { formatSlotLabel } from "@core/index";
import { useEditorStore } from "@ui/store/useEditorStore";

type FilterMode = "all" | "sync" | "SysEx" | "CC" | "flagged";

function extractSlotBadge(rawHex: string, summary: string): string | null {
  const bytes = rawHex
    .trim()
    .split(/\s+/)
    .map((h) => parseInt(h, 16))
    .filter((n) => !Number.isNaN(n));
  if (bytes.length >= 2 && (bytes[0] & 0xf0) === 0xc0) {
    const slot = bytes[1] & 0x7f;
    return `slot ${slot} (0x${slot.toString(16).padStart(2, "0")}) → ${formatSlotLabel(slot)}`;
  }
  if (bytes.length >= 7 && bytes[0] === 0xf0 && bytes[1] === 0x43 && bytes[2] === 0x58 && bytes[3] === 0x70) {
    const cmd = bytes[4];
    if (cmd === 0x0b || cmd === 0x09 || cmd === 0x0c) {
      const slot = bytes[6] & 0x7f;
      return `slot ${slot} (0x${slot.toString(16).padStart(2, "0")}) → ${formatSlotLabel(slot)}`;
    }
    if (cmd === 0x7e && bytes.length >= 9 && (bytes[6] === 0x0b || bytes[6] === 0x0c)) {
      const slot = bytes[8] & 0x7f;
      return `slot ${slot} (0x${slot.toString(16).padStart(2, "0")}) → ${formatSlotLabel(slot)}`;
    }
  }
  const m = summary.match(/\bslot\s+(\d+)/i);
  if (m) {
    const slot = Number(m[1]);
    return `slot ${slot} → ${formatSlotLabel(slot)}`;
  }
  return null;
}

export const ProtocolLogPanel: React.FC = () => {
  const { protocolLogs, protocolLogOpen, toggleProtocolLog, clearProtocolLogs, deviceMode } =
    useEditorStore();
  const [filter, setFilter] = useState<FilterMode>("all");
  const [copied, setCopied] = useState(false);

  if (!protocolLogOpen) return null;

  const filtered = protocolLogs.filter((entry) => {
    if (filter === "all") return true;
    if (filter === "sync") {
      return (
        entry.kind === "SysEx" ||
        entry.kind === "CC" ||
        entry.kind === "PC" ||
        /handshake|sync|preset|slot|save|connect/i.test(entry.summary)
      );
    }
    if (filter === "flagged") return entry.unverifiedFlags.length > 0 || entry.confidence !== "CONFIRMED";
    if (filter === "CC") return entry.kind === "CC" || entry.kind === "PC";
    return entry.kind === filter;
  });

  const handleExportTrace = () => {
    const trace = {
      exportedAt: new Date().toISOString(),
      deviceMode,
      entryCount: filtered.length,
      entries: filtered.map((e) => ({
        timestamp: e.timestamp,
        direction: e.direction,
        kind: e.kind,
        slotInfo: extractSlotBadge(e.rawHex, e.summary),
        rawHex: e.rawHex,
        summary: e.summary,
        confidence: e.confidence,
        unverifiedFlags: e.unverifiedFlags,
      })),
    };
    const blob = new Blob([JSON.stringify(trace, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trident-sync-trace-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Protocol decode log"
      className="h-56 bg-[#0E1116] border-t border-[#2A3240] flex flex-col shrink-0"
    >
      {/* Toolbar */}
      <div className="px-4 py-1.5 bg-[#14181F] border-b border-[#242C38] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Terminal className="w-3.5 h-3.5 text-sky-400" />
          <span className="text-xs font-semibold text-[#E6EAF0]">Protocol Decode Log</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1E242E] text-[#94A3B8]">
            {deviceMode === "hardware" ? "Live USB MIDI" : "Offline"}
          </span>

          <div className="flex items-center gap-1 ml-2">
            {(
              [
                ["all", "All"],
                ["sync", "Sync Trace"],
                ["SysEx", "SysEx"],
                ["CC", "CC/PC"],
                ["flagged", "Unverified/Inferred"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                  filter === id
                    ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                    : "text-[#8E98A8] hover:text-white hover:bg-[#1E242E]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportTrace}
            className="px-2 py-0.5 rounded text-[11px] text-sky-300 hover:text-white hover:bg-[#232A36] flex items-center gap-1"
            title="Export sanitized sync trace JSON (no API keys or personal data)"
          >
            <Download className="w-3 h-3" />
            <span>Export Trace</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const lines = filtered
                .slice(0, 80)
                .map((e) => `[${e.direction} ${e.kind}] ${e.summary} | ${e.rawHex}`);
              void navigator.clipboard?.writeText(lines.join("\n"));
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="px-2 py-0.5 rounded text-[11px] text-[#94A3B8] hover:text-white hover:bg-[#232A36] flex items-center gap-1"
            title="Copy visible protocol frames for debugging"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? "Copied" : "Copy Log"}</span>
          </button>
          <button
            type="button"
            onClick={clearProtocolLogs}
            className="px-2 py-0.5 rounded text-[11px] text-[#94A3B8] hover:text-white hover:bg-[#232A36] flex items-center gap-1"
            title="Clear protocol log"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            onClick={toggleProtocolLog}
            aria-label="Close protocol log"
            className="p-1 rounded text-[#94A3B8] hover:text-white hover:bg-[#232A36]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Log Table */}
      <div className="flex-1 overflow-y-auto font-mono text-[11px]">
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[#64748B] font-sans text-xs">
            No protocol frames captured yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#12161D] text-[#64748B] text-[10px] border-b border-[#222935]">
              <tr>
                <th className="py-1 px-3 w-20">Time</th>
                <th className="py-1 px-2 w-12">Dir</th>
                <th className="py-1 px-2 w-16">Type</th>
                <th className="py-1 px-2 w-[38%]">Raw Hex</th>
                <th className="py-1 px-2">Decoded Meaning & Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2029]">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#161B23]">
                  <td className="py-1 px-3 text-[#64748B] tabular-nums whitespace-nowrap">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour12: false,
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </td>
                  <td className="py-1 px-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        entry.direction === "TX"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {entry.direction}
                    </span>
                  </td>
                  <td className="py-1 px-2 text-[#94A3B8]">{entry.kind}</td>
                  <td className="py-1 px-2 text-[#CBD5E1] break-all">{entry.rawHex}</td>
                  <td className="py-1 px-2 font-sans text-[#E6EAF0]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{entry.summary}</span>
                      {filter === "sync" && extractSlotBadge(entry.rawHex, entry.summary) && (
                        <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[9px] font-mono">
                          {extractSlotBadge(entry.rawHex, entry.summary)}
                        </span>
                      )}
                      {entry.unverifiedFlags.map((flag, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 px-1.5 rounded"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {flag}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};

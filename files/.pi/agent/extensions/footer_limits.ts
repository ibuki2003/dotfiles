import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATUS_KEY = "codex-limits";
const REFRESH_MS = 2 * 60_000;

interface Window {
  used_percent?: number;
  reset_at?: number;
  limit_window_seconds?: number;
}

interface CodexUsage {
  rate_limit?: {
    primary_window?: Window;
    secondary_window?: Window;
  };
  credits?: {
    has_credits?: boolean;
    unlimited?: boolean;
    balance?: string;
  };
}
interface ClaudeUsage {
  five_hour: Window;
  seven_day: Window;
  // extra_usage
}

interface Usage {
  claude: { usage: ClaudeUsage };
  codex: { usage: CodexUsage };
}

function pad2(num: number): string {
  return num.toString().padStart(2, "0");
}

function resetIn(timestamp: number | undefined): string {
  if (timestamp === undefined) return "?";
  const minutes = Math.max(0, Math.ceil((timestamp * 1000 - Date.now()) / 60_000));
  // if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}:${pad2(minutes % 60)}`;
  return `${Math.floor(hours / 24)}d${pad2(hours % 24)}h`;
}

function formatWindow(window: Window | undefined, label?: string): string | undefined {
  if (typeof window?.used_percent !== "number") return undefined;
  const label_ = label ?? window.limit_window_seconds === 5 * 60 * 60
    ? "5h"
    : window.limit_window_seconds === 7 * 24 * 60 * 60
      ? "7d"
      : undefined;
  if (!label_) return undefined;
  return `${label_} ${Math.round(100 - window.used_percent)}% ${resetIn(window.reset_at)}`;
  // return `${Math.round(100 - window.used_percent)}% ${resetIn(window.reset_at)}`;
}

export default function (pi: ExtensionAPI) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let generation = 0;

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    clearInterval(timer);
    const current = ++generation;

    async function refresh() {
      try {
        const response = await fetch("https://codex-usage.fuwa.dev/usage", {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const usage = (await response.json()) as Usage;

        const codexusage = usage.codex.usage;
        const codexcredits = codexusage.credits;
        const claudeusage = usage.claude.usage;

        const sections = [
          [
            formatWindow(codexusage.rate_limit?.primary_window),
            formatWindow(codexusage.rate_limit?.secondary_window),
            codexcredits?.has_credits && `credits ${codexcredits.unlimited ? "∞" : codexcredits.balance ?? "?"}`,
          ],
          [
            formatWindow(claudeusage.five_hour, "5h"),
            formatWindow(claudeusage.seven_day, "7d")
          ],
        ]; //.filter((value): value is string => !!value);
        const sections1 = sections.map(segments => segments.filter((value): value is string => !!value).join(" · "));
        const all = sections1.join(" | ");
        if (current === generation) ctx.ui.setStatus(STATUS_KEY, all);
      } catch {
        // Keep the last successful value when a refresh fails.
      }
    }

    void refresh();
    timer = setInterval(() => void refresh(), REFRESH_MS);
    timer.unref();
  });

  pi.on("session_shutdown", (_event, ctx) => {
    ++generation;
    clearInterval(timer);
    timer = undefined;
    if (ctx.mode === "tui") ctx.ui.setStatus(STATUS_KEY, undefined);
  });
}

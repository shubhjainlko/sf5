import { Keyboard, X } from "lucide-react";

interface ShortcutHelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ITEMS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: "Ctrl/Cmd + K  or  /", description: "Open global Command Palette and event search" },
  { keys: "J / K", description: "Select next or previous conjunction event in queue" },
  { keys: "A", description: "Jump to Approve decision control in Collision Center" },
  { keys: "O", description: "Jump to Override decision control in Collision Center" },
  { keys: "Space (Replay)", description: "Play / pause orbital replay timeline" },
  { keys: "Left / Right (Replay)", description: "Step replay timeline backward or forward" },
  { keys: "1 / 2 / 3 (Replay)", description: "Load curated scenario (Rising / Safe / Fragile)" },
  { keys: "?", description: "Show or hide this keyboard shortcuts reference" },
];

export function ShortcutHelpModal({ open, onClose }: ShortcutHelpModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts Reference"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-subtle bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-5 w-5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-secondary hover:bg-elevated hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-4 divide-y divide-subtle">
          {SHORTCUT_ITEMS.map((item) => (
            <li key={item.keys} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-secondary">{item.description}</span>
              <kbd className="shrink-0 rounded-lg border border-subtle bg-elevated px-2.5 py-1 font-mono text-xs font-semibold text-ink">
                {item.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

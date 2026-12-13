import { useEffect } from "react";

interface KeyboardShortcutHandlers {
  onOpenCommandPalette?: () => void;
  onToggleHelp?: () => void;
  onMoveNext?: () => void;
  onMovePrev?: () => void;
  onFocusApprove?: () => void;
  onFocusOverride?: () => void;
  onCloseModals?: () => void;
}

function isTypingContext(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  return target.isContentEditable || target.closest("[contenteditable='true']") !== null;
}

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        handlers.onCloseModals?.();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        handlers.onOpenCommandPalette?.();
        return;
      }

      if (isTypingContext(event.target)) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        handlers.onOpenCommandPalette?.();
      } else if (event.key === "?") {
        event.preventDefault();
        handlers.onToggleHelp?.();
      } else if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        handlers.onMoveNext?.();
      } else if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        handlers.onMovePrev?.();
      } else if (event.key.toLowerCase() === "a") {
        handlers.onFocusApprove?.();
      } else if (event.key.toLowerCase() === "o") {
        handlers.onFocusOverride?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handlers]);
}

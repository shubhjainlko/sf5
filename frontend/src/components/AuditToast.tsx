import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from "lucide-react";
import { useEffect } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";

export interface AuditToastData {
  id: number;
  title: string;
  eventId: string;
  subtitle: string;
  tone: "teal" | "amber" | "red";
}

interface AuditToastProps {
  toast: AuditToastData | null;
  onDismiss: () => void;
}

export function AuditToast({ toast, onDismiss }: AuditToastProps) {
  const { motionReduced } = useLiteMode();

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 5500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, onDismiss]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-50 flex max-w-sm justify-end"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            data-testid="audit-toast"
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={motionReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: motionReduced ? 0.14 : 0.28, ease: MOTION_EASE_OUT }}
            className={`glass-overlay pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-2xl ${
              toast.tone === "teal"
                ? "border-[#2BB3A8]/60"
                : toast.tone === "amber"
                  ? "border-[#F2A93B]/60"
                  : "border-[#C8412D]/70"
            }`}
          >
            {toast.tone === "teal" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2BB3A8]" aria-hidden="true" />
            ) : toast.tone === "amber" ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F2A93B]" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#F27D6D]" aria-hidden="true" />
            )}

            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-[#F1F5F9]">{toast.title}</p>
              <p className="mt-0.5 font-mono text-xs text-[#5CC2F2]">{toast.eventId}</p>
              <p className="mt-1 text-xs text-[#CBD5E1]">{toast.subtitle}</p>
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#94A3B8] hover:bg-[#18243D] hover:text-[#F1F5F9]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

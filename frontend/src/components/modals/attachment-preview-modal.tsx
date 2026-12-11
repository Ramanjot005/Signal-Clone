"use client";

import { useEffect } from "react";
import { Download, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { resolveMediaUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/conversation-helpers";
import type { Attachment } from "@/types";

interface AttachmentPreviewModalProps {
  attachment: Attachment | null;
  onClose: () => void;
}

export function AttachmentPreviewModal({
  attachment,
  onClose,
}: AttachmentPreviewModalProps) {
  useEffect(() => {
    if (!attachment) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;
  const url = resolveMediaUrl(attachment.url) ?? "#";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${attachment.file_name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col bg-black/85 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center justify-between text-white"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{attachment.file_name}</p>
          <p className="text-xs text-white/70">
            {formatFileSize(attachment.file_size)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={url}
            download={attachment.file_name}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-medium text-white transition-colors hover:bg-white/25"
          >
            <Download className="size-4" />
            <span>Download</span>
          </a>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close preview"
            className="rounded-xl text-white hover:bg-white/15 hover:text-white"
          >
            <X className="size-5" />
          </Button>
        </div>
      </div>

      <div
        onClick={onClose}
        className="flex min-h-0 flex-1 items-center justify-center p-4"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={attachment.file_name}
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
        />
      </div>
    </div>
  );
}

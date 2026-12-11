import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface SignalLogoProps {
  className?: string;
}

export function SignalLogo({ className }: SignalLogoProps) {
  return (
    <div
      className={cn(
        "flex size-10 items-center justify-center rounded-2xl bg-[var(--signal-blue)] text-white shadow-sm",
        className
      )}
    >
      <MessageCircle className="size-5 fill-current" />
    </div>
  );
}

import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("scroll-shadow overflow-x-auto", className)}>{children}</div>;
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("w-full border-collapse text-[13px]", className)} {...props} />;
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-surface-2/80 text-left", className)} {...props} />;
}

export function TH({ className, numeric, ...props }: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn("h-9 border-b border-line px-4 text-[12px] font-medium whitespace-nowrap text-ink-3 first:pl-4 sm:first:pl-5 last:pr-4 sm:last:pr-5", numeric && "text-right", className)}
      {...props}
    />
  );
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("border-b border-line transition-colors last:border-b-0 hover:bg-[#f8f9fa]", className)} {...props} />;
}

export function TD({ className, numeric, ...props }: ComponentProps<"td"> & { numeric?: boolean }) {
  return <td className={cn("px-4 py-2.5 align-middle text-ink first:pl-4 sm:first:pl-5 last:pr-4 sm:last:pr-5", numeric && "num text-right whitespace-nowrap", className)} {...props} />;
}

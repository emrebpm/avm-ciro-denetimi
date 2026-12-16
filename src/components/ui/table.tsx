import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("scroll-shadow overflow-x-auto", className)}>{children}</div>;
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("w-full border-collapse text-[13px]", className)} {...props} />;
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-surface-2 text-left", className)} {...props} />;
}

export function TH({ className, numeric, children, ...props }: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn("h-8 border-b border-line-strong px-3 text-[12px] font-semibold whitespace-nowrap text-ink-2 first:pl-4 last:pr-4 [&+th]:border-l [&+th]:border-l-line", numeric && "text-right", className)}
      {...props}
    >
      {tx(children)}
    </th>
  );
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("border-b border-line last:border-b-0 even:bg-zebra hover:bg-hover-soft", className)} {...props} />;
}

export function TD({ className, numeric, ...props }: ComponentProps<"td"> & { numeric?: boolean }) {
  return <td className={cn("px-3 py-1.5 align-middle text-ink first:pl-4 last:pr-4 [&+td]:border-l [&+td]:border-l-line-soft", numeric && "num text-right whitespace-nowrap", className)} {...props} />;
}

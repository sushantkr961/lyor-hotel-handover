"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="bottom-left"
      toastOptions={{
        classNames: {
          toast: "!bg-ink !text-paper !border-0 !rounded-md !font-sans !text-sm",
          description: "!text-paper/80",
        },
      }}
    />
  );
}

"use client";

import { useEffect } from "react";

/** Registra o service worker (só em produção: no `next dev` ele atrapalha o recarregamento). */
export function SWRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

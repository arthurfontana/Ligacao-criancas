"use client";

import { useCallback, useEffect, useState } from "react";
import { SETTINGS_PADRAO, lerSettings, salvarSettings, type Settings } from "@/lib/settings";

/**
 * Configuração dos pais. Começa com o padrão (igual no servidor e no navegador) e lê o localStorage logo
 * depois da primeira pintura, para a hidratação não divergir. Cada mudança é guardada na hora.
 */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>({ ...SETTINGS_PADRAO, personagens: [] });
  const [hidratado, setHidratado] = useState(false);

  useEffect(() => {
    setSettings(lerSettings());
    setHidratado(true);
  }, []);

  const update = useCallback((mudar: Partial<Settings> | ((s: Settings) => Settings)) => {
    setSettings((prev) => {
      const next = typeof mudar === "function" ? mudar(prev) : { ...prev, ...mudar };
      salvarSettings(next);
      return next;
    });
  }, []);

  return { settings, update, hidratado };
}

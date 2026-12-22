import { useEffect, useState } from 'react';
import type { BeforeInstallPromptEvent } from '../lib/installPrompt';
import { isNativeApp } from '../lib/native';

/**
 * Exposes native browser "Install App" prompt on Android Chrome / Edge / desktop,
 * and automatically hides when already installed or inside Capacitor native WebView.
 */
export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (isNativeApp()) {
      setInstalled(true);
      return;
    }
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      setInstalled(true);
      return;
    }

    const onPromptReady = () => setDeferredPrompt(window.installPrompt ?? null);
    onPromptReady();
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('installpromptready', onPromptReady);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('installpromptready', onPromptReady);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function triggerInstall() {
    if (!deferredPrompt) return;
    // A prompt can only be shown once.
    window.installPrompt = null;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstalled(true);
    }
    setDeferredPrompt(null);
  }

  return {
    canInstall: Boolean(deferredPrompt) && !installed,
    triggerInstall,
  };
}

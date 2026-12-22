export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    installPrompt?: BeforeInstallPromptEvent | null;
  }
}

/**
 * Runs in the page head: browsers offer installation once, often before React has started.
 */
export const CATCH_INSTALL_PROMPT = `addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.installPrompt = e;
  dispatchEvent(new Event('installpromptready'));
});`;

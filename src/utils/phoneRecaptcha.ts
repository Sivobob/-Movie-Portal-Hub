import type { Auth, RecaptchaParameters, RecaptchaVerifier } from 'firebase/auth';

export type RecaptchaVerifierConstructor = new (
  auth: Auth,
  containerOrId: HTMLElement | string,
  parameters?: RecaptchaParameters
) => RecaptchaVerifier;

let globalRecaptchaSlotSeq = 0;

/**
 * Manages Firebase RecaptchaVerifier lifecycle safely across React StrictMode,
 * tab switches, OTP resends, and Android WebView re-renders.
 *
 * Always mounts each RecaptchaVerifier onto a brand-new, uniquely-ID'd child
 * container element rather than reusing a static DOM node, preventing Google's
 * grecaptcha.render() from throwing "reCAPTCHA has already been rendered in this element".
 */
export class PhoneRecaptchaManager {
  private verifier: RecaptchaVerifier | null = null;
  private slotElement: HTMLElement | null = null;
  private hostElement: HTMLElement | null = null;

  public dispose(): void {
    if (this.verifier) {
      try {
        this.verifier.clear();
      } catch {
        // Ignore if verifier was already destroyed or never rendered
      }
      this.verifier = null;
    }

    if (this.slotElement) {
      try {
        this.slotElement.remove();
      } catch {
        // Ignore DOM detachment issues
      }
      this.slotElement = null;
    }

    if (this.hostElement) {
      try {
        this.hostElement.innerHTML = '';
      } catch {
        // Ignore
      }
    }
  }

  public createFreshVerifier(
    authInstance: Auth,
    hostElement: HTMLElement,
    RecaptchaVerifierCtor: RecaptchaVerifierConstructor,
    options?: {
      onExpired?: () => void;
      onError?: () => void;
    }
  ): RecaptchaVerifier {
    // Always dispose any prior widget and DOM slot before creating a replacement
    this.dispose();
    this.hostElement = hostElement;

    const slot = document.createElement('div');
    globalRecaptchaSlotSeq += 1;
    slot.id = `mp-recaptcha-slot-${Date.now()}-${globalRecaptchaSlotSeq}`;
    hostElement.appendChild(slot);
    this.slotElement = slot;

    const verifier = new RecaptchaVerifierCtor(authInstance, slot, {
      size: 'invisible',
      callback: () => {},
      'expired-callback': () => {
        this.dispose();
        options?.onExpired?.();
      },
      'error-callback': () => {
        this.dispose();
        options?.onError?.();
      },
    });

    this.verifier = verifier;
    return verifier;
  }

  public hasActiveVerifier(): boolean {
    return this.verifier !== null;
  }

  public getCurrentSlotId(): string | null {
    return this.slotElement?.id ?? null;
  }
}

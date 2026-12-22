import { useState } from 'react';
import { ArrowRight, Check, Copy, Download, Smartphone } from 'lucide-react';
import type { AppPage } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

const { upiId, payee, qrImage } = SITE_CONFIG.support;
const UPI_LINK = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payee)}&cu=INR`;

const SECONDARY =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 px-4 py-3 text-sm font-bold transition';

export function SupportPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copyId() {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
      <div className="grid md:grid-cols-[minmax(0,1fr)_22rem] gap-8 md:gap-12 items-start">
        <div>
          <CoffeeCup />
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-4">
            Buy me a coffee
          </h1>
          <p className="text-base text-slate-600 mt-2 leading-relaxed">
            I’m {payee}, a student at IIEST Shibpur, and I build and run {SITE_CONFIG.appName}{' '}
            myself. If it saved you a wrong bus or a long wait, you can buy me a coffee.
          </p>
          <ul className="mt-5 list-disc pl-5 space-y-1.5 text-sm text-slate-700 leading-relaxed">
            <li>Any small amount helps with running costs, such as hosting and a domain name.</li>
            <li>It is completely optional. The app stays free, and paying unlocks nothing extra.</li>
            <li>This is a personal gift to the developer, not a charity donation.</li>
          </ul>
          <p className="mt-6 text-sm text-slate-600">
            No money to spare? Correcting a route helps just as much.
          </p>
          <button
            onClick={() => onNavigate('contribute')}
            className="inline-flex items-center gap-1.5 py-1.5 text-sm font-bold text-[#004B8D] hover:underline"
          >
            Add or correct a route
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <section
          aria-labelledby="pay-heading"
          className="rounded-2xl bg-white border border-slate-200 shadow-card p-5 sm:p-6"
        >
          <h2 id="pay-heading" className="text-lg font-bold text-slate-900 text-center">
            Scan with any UPI app
          </h2>
          <img
            src={qrImage}
            width={720}
            height={720}
            alt={`UPI QR code to pay ${payee} at ${upiId}`}
            className="mt-3 w-full max-w-[17rem] h-auto mx-auto"
          />
          <p className="mt-3 text-center text-sm text-slate-600">
            {payee}
            <span className="block font-bold text-slate-900 select-all">{upiId}</span>
          </p>
          <div className="mt-4 grid gap-2">
            <a
              href={UPI_LINK}
              className="sm:hidden inline-flex items-center justify-center gap-2 rounded-xl bg-[#004B8D] hover:bg-[#003a6e] text-white px-4 py-3 text-sm font-bold transition"
            >
              <Smartphone className="w-4 h-4" />
              Open a UPI app
            </a>
            <button onClick={copyId} className={SECONDARY}>
              {copyState === 'copied' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copyState === 'copied' ? 'UPI ID copied' : 'Copy UPI ID'}
            </button>
            <a href={qrImage} download="kolkata-go-upi-qr.png" className={SECONDARY}>
              <Download className="w-4 h-4" />
              Save QR code
            </a>
          </div>
          <p role="status" className="text-xs text-rose-700 text-center">
            {copyState === 'failed' && 'Could not copy. Press and hold the UPI ID to select it.'}
          </p>
          <p className="mt-3 text-xs text-slate-500 leading-relaxed">
            Before you pay, check that your app shows the name {payee}. Payment happens in your UPI
            app; this website never asks for your PIN or bank details. See the{' '}
            <a
              href="#privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('privacy');
              }}
              className="underline underline-offset-2 hover:text-[#004B8D]"
            >
              Privacy Policy
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}

function CoffeeCup() {
  return (
    <svg viewBox="0 0 88 88" className="w-20 h-20" aria-hidden="true">
      <g fill="none" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round">
        <path d="M28 24c-5-6 5-10 0-18" />
        <path d="M40 24c-5-6 5-10 0-18" />
        <path d="M52 24c-5-6 5-10 0-18" />
      </g>
      <path d="M64 42h5a10 10 0 0 1 0 20h-7" fill="none" stroke="#004B8D" strokeWidth="6" />
      <path d="M12 34h56v24a18 18 0 0 1-18 18H30a18 18 0 0 1-18-18z" fill="#004B8D" />
      <ellipse cx="40" cy="34" rx="28" ry="6" fill="#0A5FA8" />
      <ellipse cx="40" cy="34.5" rx="23" ry="4" fill="#5B3420" />
      <path d="M8 82h64" stroke="#F5B700" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

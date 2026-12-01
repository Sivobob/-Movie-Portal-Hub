import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

const BRAND_LETTERS = ['M', 'O', 'V', 'I', 'E', ' ', 'H', 'U', 'B'];

// Subtle cinematic arch offsets matching the iconic curved bottom wordmark silhouette
const LETTER_ARCH_OFFSETS = [0, 2, 3.5, 4.5, 5, 5, 4.5, 3.5, 2, 0];

export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const [started, setStarted] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const startTimer = setTimeout(() => {
      setStarted(true);
    }, 80);

    const fadeTimer = setTimeout(() => {
      setFadingOut(true);
    }, 2850);

    const doneTimer = setTimeout(() => {
      onFinishRef.current();
    }, 3250);

    return () => {
      clearTimeout(startTimer);
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black select-none overflow-hidden"
      initial={{ opacity: 1 }}
      animate={{ opacity: fadingOut ? 0 : 1 }}
      transition={{ duration: 0.4, ease: 'easeInOut' }}
    >
      <div className="flex flex-col items-center justify-center space-y-10 px-4">
        {/* Letter-by-letter Red MOVIE HUB Wordmark Reveal */}
        <div
          aria-label="MOVIE HUB"
          className="flex items-center justify-center font-black uppercase text-[#E50914]"
          style={{
            fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
            textShadow: '0 0 24px rgba(229, 9, 20, 0.35)',
          }}
        >
          {BRAND_LETTERS.map((char, index) => {
            if (char === ' ') {
              return <span key={`space-${index}`} className="w-3 sm:w-4" />;
            }

            const archY = LETTER_ARCH_OFFSETS[index] ?? 0;

            return (
              <motion.span
                key={`${char}-${index}`}
                initial={{ opacity: 0, scale: 0.72, y: 14 + archY }}
                animate={
                  started
                    ? { opacity: 1, scale: 1, y: archY }
                    : { opacity: 0, scale: 0.72, y: 14 + archY }
                }
                transition={{
                  duration: 0.28,
                  delay: index * 0.1,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="inline-block text-[2.35rem] sm:text-[3.5rem] leading-none tracking-[0.04em] origin-center"
              >
                {char}
              </motion.span>
            );
          })}
        </div>

        {/* Pure Red Curved Loading Spinner Arc */}
        <motion.div
          initial={{ opacity: 0, scale: 0.85 }}
          animate={started ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.85 }}
          transition={{ duration: 0.35, delay: 0.95 }}
          className="flex items-center justify-center"
        >
          <svg
            className="w-9 h-9 animate-spin"
            viewBox="0 0 36 36"
            fill="none"
            aria-label="Loading"
          >
            <circle
              cx="18"
              cy="18"
              r="14"
              stroke="#E50914"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray="62 28"
            />
          </svg>
        </motion.div>
      </div>
    </motion.div>
  );
}

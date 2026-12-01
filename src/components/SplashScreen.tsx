import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const [riseStarted, setRiseStarted] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    // Wait two frames / 100ms after mount so WebView paints pure black first
    // and the bottom-to-center motion is clearly visible from frame 1.
    const startTimer = setTimeout(() => {
      setRiseStarted(true);
    }, 100);

    const fadeTimer = setTimeout(() => {
      setFadingOut(true);
    }, 3000);

    const doneTimer = setTimeout(() => {
      onFinishRef.current();
    }, 3400);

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
      {/* Expanding cinematic red radial aura behind logo */}
      <motion.div
        aria-hidden="true"
        initial={{ scale: 0.35, opacity: 0 }}
        animate={riseStarted ? { scale: 1.15, opacity: 1 } : { scale: 0.35, opacity: 0 }}
        transition={{ duration: 1.5, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute w-72 h-72 rounded-full bg-[#E50914]/25 blur-[75px]"
      />

      {/* MOVIE BOX Logo visibly rising from bottom of screen to center */}
      <motion.div
        initial={{ y: '44vh', scale: 0.65, opacity: 0 }}
        animate={
          riseStarted
            ? { y: 0, scale: 1, opacity: 1 }
            : { y: '44vh', scale: 0.65, opacity: 0 }
        }
        transition={{ duration: 1.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex flex-col items-center justify-center space-y-7 px-6"
      >
        <motion.h1
          initial={{ letterSpacing: '0.1em', filter: 'brightness(0.8)' }}
          animate={
            riseStarted
              ? { letterSpacing: '0.2em', filter: 'brightness(1.15)' }
              : { letterSpacing: '0.1em', filter: 'brightness(0.8)' }
          }
          transition={{ duration: 1.4, delay: 0.3, ease: 'easeOut' }}
          className="text-4xl sm:text-6xl font-black text-[#E50914] uppercase text-center"
          style={{
            fontFamily: 'system-ui, -apple-system, sans-serif',
            textShadow:
              '0 0 28px rgba(229, 9, 20, 0.9), 0 0 64px rgba(229, 9, 20, 0.55)',
          }}
        >
          MOVIE BOX
        </motion.h1>

        {/* Smooth Red Curved Loading Spinner */}
        <motion.div
          initial={{ opacity: 0, scale: 0.75 }}
          animate={
            riseStarted
              ? { opacity: 1, scale: 1 }
              : { opacity: 0, scale: 0.75 }
          }
          transition={{ duration: 0.45, delay: 1.1 }}
          className="flex items-center justify-center pt-1"
        >
          <div className="w-10 h-10 rounded-full border-[3px] border-neutral-800 border-t-[#E50914] border-r-[#E50914]/50 animate-spin shadow-[0_0_18px_rgba(229,9,20,0.6)]" />
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

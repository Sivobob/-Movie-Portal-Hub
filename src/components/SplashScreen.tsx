import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    const t = setTimeout(() => {
      onFinishRef.current();
    }, 2800);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black select-none overflow-hidden"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.6, ease: 'easeInOut' }}
    >
      {/* Cinematic Rising MOVIE BOX Animation */}
      <motion.div
        initial={{ y: 120, scale: 0.5, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        transition={{ duration: 1.8, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center justify-center space-y-6"
      >
        <div className="relative flex items-center justify-center">
          <h1
            className="text-4xl sm:text-6xl font-black tracking-widest text-[#E50914] uppercase text-center"
            style={{
              fontFamily: 'system-ui, -apple-system, sans-serif',
              textShadow: '0 0 35px rgba(229, 9, 20, 0.75), 0 0 70px rgba(229, 9, 20, 0.4)',
              letterSpacing: '0.18em',
            }}
          >
            MOVIE BOX
          </h1>
        </div>

        {/* Premium Red Curved Loading Spinner */}
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.8 }}
          className="flex items-center justify-center pt-2"
        >
          <div className="w-9 h-9 rounded-full border-[3px] border-neutral-800 border-t-[#E50914] animate-spin shadow-[0_0_15px_rgba(229,9,20,0.5)]" />
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronRight } from 'lucide-react';

interface OnboardingScreenProps {
  onGetStarted: () => void;
}

const slides = [
  {
    id: 1,
    title: 'Endless Blockbuster Movies',
    subtitle: 'Stream thousands of hit movies in stunning HD quality instantly.',
    image: '/posters/tg_4451036277_1337.jpg',
    fallbackBg: 'from-purple-900/80 via-black to-black',
  },
  {
    id: 2,
    title: 'Binge-Worthy Web Series',
    subtitle: 'Explore captivating seasons and episodes across every genre.',
    image: '/posters/tg_series_4451036277_3338.jpg',
    fallbackBg: 'from-blue-900/80 via-black to-black',
  },
  {
    id: 3,
    title: 'Latest Releases Every Week',
    subtitle: 'Never miss out on brand-new movies and trending series premieres.',
    image: '/posters/tg_4451036277_1397.jpg',
    fallbackBg: 'from-red-950/80 via-black to-black',
  },
  {
    id: 4,
    title: 'Discover Endless Genres',
    subtitle: 'From action and thriller to romance and comedy, find what you love.',
    image: '/posters/tg_4451036277_1410.jpg',
    fallbackBg: 'from-emerald-950/80 via-black to-black',
  },
  {
    id: 5,
    title: 'Watch Anywhere, Anytime',
    subtitle: 'Enjoy seamless streaming on your phone, tablet, or TV.',
    image: '/posters/tg_4451036277_1500.jpg',
    fallbackBg: 'from-amber-950/80 via-black to-black',
  },
];

export default function OnboardingScreen({ onGetStarted }: OnboardingScreenProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartXRef = useRef<number>(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const diff = e.changedTouches[0].clientX - touchStartXRef.current;
    if (Math.abs(diff) > 50) {
      if (diff < 0) {
        setCurrentIndex((prev) => (prev < slides.length - 1 ? prev + 1 : prev));
      } else {
        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : prev));
      }
    }
  };

  const current = slides[currentIndex];

  return (
    <div
      className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none overflow-hidden touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Background Cinematic Artwork with gradient scrim */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, scale: 1.08 }}
            animate={{ opacity: 0.65, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.6, ease: 'easeInOut' }}
            className="absolute inset-0"
          >
            <img
              src={current.image}
              alt={current.title}
              className="w-full h-full object-cover filter brightness-90"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
            <div className={`absolute inset-0 bg-gradient-to-t ${current.fallbackBg} opacity-95`} />
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-transparent to-black/80" />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Top Header / Brand */}
      <header className="relative z-20 flex items-center justify-between px-6 py-5 pt-[max(1.2rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2">
          <span className="text-xl font-black tracking-widest text-[#E50914] uppercase">
            MOVIE BOX
          </span>
        </div>
        <button
          type="button"
          onClick={onGetStarted}
          className="text-xs font-bold text-neutral-300 hover:text-white px-3 py-1.5 rounded-full bg-white/10 backdrop-blur-md cursor-pointer transition-colors"
        >
          Sign In
        </button>
      </header>

      {/* Center / Bottom Content Carousel */}
      <div className="relative z-20 flex-1 flex flex-col justify-end px-6 pb-10 sm:pb-12 max-w-xl mx-auto w-full">
        <div className="space-y-6 text-center">
          {/* Slide Text Details */}
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id}
              initial={{ opacity: 0, y: 25 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -25 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="space-y-3"
            >
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white leading-tight">
                {current.title}
              </h2>
              <p className="text-sm sm:text-base text-neutral-300 max-w-md mx-auto leading-relaxed">
                {current.subtitle}
              </p>
            </motion.div>
          </AnimatePresence>

          {/* 5 Pagination Indicators */}
          <div className="flex items-center justify-center gap-2 py-2">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                aria-label={`Go to slide ${idx + 1}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === currentIndex ? 'w-8 bg-[#E50914]' : 'w-2 bg-white/30 hover:bg-white/50'
                }`}
              />
            ))}
          </div>

          {/* Prominent GET STARTED Button */}
          <div className="pt-2">
            <button
              type="button"
              onClick={onGetStarted}
              className="w-full max-w-md mx-auto bg-[#E50914] hover:bg-[#b80710] active:scale-95 text-white font-black text-base py-4 px-6 rounded-2xl shadow-xl shadow-red-600/30 flex items-center justify-center gap-2 uppercase tracking-wider cursor-pointer transition-all"
            >
              <span>GET STARTED</span>
              <ChevronRight size={18} className="stroke-[3]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

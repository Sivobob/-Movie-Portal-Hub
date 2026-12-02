import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface OnboardingScreenProps {
  onGetStarted: () => void;
}

const slides = [
  {
    id: 1,
    category: 'Movies',
    title: 'Unlimited Blockbuster Movies',
    subtitle: 'Stream thousands of hit movies in stunning HD quality — completely free.',
    image: '/posters/tg_4451036277_1337.jpg',
    fallbackBg: 'from-red-950/80 via-black to-black',
  },
  {
    id: 2,
    category: 'Web Series',
    title: 'Binge-Worthy Web Series',
    subtitle: 'Explore gripping seasons and full episodes across all your favorite shows.',
    image: '/posters/tg_series_4451036277_3338.jpg',
    fallbackBg: 'from-blue-950/80 via-black to-black',
  },
  {
    id: 3,
    category: 'Latest Releases',
    title: 'Latest Releases Daily',
    subtitle: 'Never miss out on brand-new movies and trending series premieres.',
    image: '/posters/tg_4451036277_1397.jpg',
    fallbackBg: 'from-purple-950/80 via-black to-black',
  },
  {
    id: 4,
    category: 'Discover Entertainment',
    title: 'Discover Every Genre',
    subtitle: 'From action and thriller to romance and comedy, find what you love.',
    image: '/posters/tg_4451036277_1410.jpg',
    fallbackBg: 'from-emerald-950/80 via-black to-black',
  },
  {
    id: 5,
    category: 'Watch Anywhere',
    title: 'Watch Anywhere, Anytime',
    subtitle: 'Enjoy seamless free streaming on your phone, tablet, or TV.',
    image: '/posters/tg_4451036277_1500.jpg',
    fallbackBg: 'from-amber-950/80 via-black to-black',
  },
];

export default function OnboardingScreen({ onGetStarted }: OnboardingScreenProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const touchStartXRef = useRef<number>(0);

  const goToSlide = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= slides.length || nextIdx === currentIndex) return;
    setDirection(nextIdx > currentIndex ? 1 : -1);
    setCurrentIndex(nextIdx);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const diff = e.changedTouches[0].clientX - touchStartXRef.current;
    if (Math.abs(diff) > 40) {
      if (diff < 0 && currentIndex < slides.length - 1) {
        goToSlide(currentIndex + 1);
      } else if (diff > 0 && currentIndex > 0) {
        goToSlide(currentIndex - 1);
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
      {/* Background Cinematic Artwork with smooth directional transition */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={current.id}
            custom={direction}
            initial={{ opacity: 0, x: direction > 0 ? 45 : -45, scale: 1.06 }}
            animate={{ opacity: 0.72, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: direction > 0 ? -45 : 45, scale: 0.98 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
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
            <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-transparent to-black" />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Top Header / Brand + Slide Progress */}
      <header className="relative z-20 flex items-center justify-between px-6 py-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <span className="text-xl font-black tracking-widest text-[#E50914] uppercase">
          MOVIE HUB
        </span>
        <span className="text-xs font-bold text-neutral-200 px-3 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md">
          {currentIndex + 1} / {slides.length}
        </span>
      </header>

      {/* Center / Bottom Content Carousel */}
      <div className="relative z-20 flex-1 flex flex-col justify-end px-6 pb-8 sm:pb-12 max-w-xl mx-auto w-full pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="space-y-5 text-center">
          {/* Slide Category Badge + Headline */}
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={current.id}
              custom={direction}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="space-y-2.5"
            >
              <div className="inline-block px-3 py-1 rounded-full bg-[#E50914]/20 border border-[#E50914]/40 text-[#ff4d57] text-[11px] font-bold uppercase tracking-widest">
                {current.category}
              </div>
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white leading-tight">
                {current.title}
              </h2>
              <p className="text-sm sm:text-base text-neutral-300 max-w-md mx-auto leading-relaxed">
                {current.subtitle}
              </p>
            </motion.div>
          </AnimatePresence>

          {/* 5 Pagination Indicators + Prev/Next Controls */}
          <div className="flex items-center justify-center gap-4 py-1">
            <button
              type="button"
              onClick={() => goToSlide(currentIndex - 1)}
              disabled={currentIndex === 0}
              aria-label="Previous slide"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-25 flex items-center justify-center text-white transition-all cursor-pointer"
            >
              <ChevronLeft size={18} />
            </button>

            <div className="flex items-center justify-center gap-2">
              {slides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => goToSlide(idx)}
                  aria-label={`Go to slide ${idx + 1}: ${slide.category}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === currentIndex ? 'w-8 bg-[#E50914]' : 'w-2 bg-white/30 hover:bg-white/50'
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => goToSlide(currentIndex + 1)}
              disabled={currentIndex === slides.length - 1}
              aria-label="Next slide"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-25 flex items-center justify-center text-white transition-all cursor-pointer"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {/* Prominent GET STARTED Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onGetStarted}
              className="w-full max-w-md mx-auto bg-[#E50914] hover:bg-[#b80710] active:scale-[0.98] text-white font-black text-base py-4 px-6 rounded-2xl shadow-xl shadow-red-600/35 flex items-center justify-center gap-2 uppercase tracking-wider cursor-pointer transition-all"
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

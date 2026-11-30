import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Clapperboard, Tv, Download, Menu } from 'lucide-react';
import { useDownloads } from '../hooks/useDownloads';

interface AndroidBottomNavProps {
  activeCategory?: string | null;
  onSelectCategory?: (category: string | null) => void;
}

export default function AndroidBottomNav({
  activeCategory: _activeCategory,
  onSelectCategory,
}: AndroidBottomNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeDownloads, downloads } = useDownloads();

  const runningDownload =
    activeDownloads.find((d) => d.status === 'downloading') || activeDownloads[0] || null;
  const pathname = location.pathname;
  const categoryParam = searchParams.get('category');

  // Hide bottom bar on Admin, Settings, Search routes
  if (pathname === '/admin' || pathname === '/settings' || pathname === '/search') {
    return null;
  }

  const isHome = pathname === '/' && !categoryParam;
  const isSeries = pathname === '/' && categoryParam === 'Series';
  const isMovies = pathname === '/' && Boolean(categoryParam) && categoryParam !== 'Series';
  const isDownloads = pathname === '/downloads';
  const isMore = pathname === '/me';

  const goHome = () => {
    if (onSelectCategory) onSelectCategory(null);
    navigate('/');
  };

  const goMovies = () => {
    if (onSelectCategory) onSelectCategory('Movies');
    navigate('/?category=Movies');
  };

  const goSeries = () => {
    if (onSelectCategory) onSelectCategory('Series');
    navigate('/?category=Series');
  };

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 bg-[#090810]/95 border-t border-white/[0.08] backdrop-blur-xl px-2 sm:px-6 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-5 items-center text-center">
        {/* 1. Home */}
        <button
          type="button"
          onClick={goHome}
          className={`flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isHome ? 'text-[#a855f7]' : 'text-neutral-400 hover:text-neutral-200'
          }`}
          aria-label="Home"
        >
          <div className={`w-8 h-7 rounded-lg flex items-center justify-center ${isHome ? 'bg-purple-500/15' : ''}`}>
            <Home size={20} className={isHome ? 'stroke-[2.4] fill-purple-500/20' : 'stroke-[1.9]'} />
          </div>
          <span className={`text-[11px] mt-0.5 tracking-tight ${isHome ? 'font-bold text-[#a855f7]' : 'font-medium'}`}>
            Home
          </span>
        </button>

        {/* 2. Movies */}
        <button
          type="button"
          onClick={goMovies}
          className={`flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isMovies ? 'text-[#a855f7]' : 'text-neutral-400 hover:text-neutral-200'
          }`}
          aria-label="Movies"
        >
          <div className={`w-8 h-7 rounded-lg flex items-center justify-center ${isMovies ? 'bg-purple-500/15' : ''}`}>
            <Clapperboard size={20} className={isMovies ? 'stroke-[2.4]' : 'stroke-[1.9]'} />
          </div>
          <span className={`text-[11px] mt-0.5 tracking-tight ${isMovies ? 'font-bold text-[#a855f7]' : 'font-medium'}`}>
            Movies
          </span>
        </button>

        {/* 3. Series */}
        <button
          type="button"
          onClick={goSeries}
          className={`flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isSeries ? 'text-[#a855f7]' : 'text-neutral-400 hover:text-neutral-200'
          }`}
          aria-label="Series"
        >
          <div className={`w-8 h-7 rounded-lg flex items-center justify-center ${isSeries ? 'bg-purple-500/15' : ''}`}>
            <Tv size={20} className={isSeries ? 'stroke-[2.4]' : 'stroke-[1.9]'} />
          </div>
          <span className={`text-[11px] mt-0.5 tracking-tight ${isSeries ? 'font-bold text-[#a855f7]' : 'font-medium'}`}>
            Series
          </span>
        </button>

        {/* 4. Downloads */}
        <button
          type="button"
          onClick={() => navigate('/downloads')}
          className={`flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isDownloads ? 'text-[#a855f7]' : 'text-neutral-400 hover:text-neutral-200'
          }`}
          aria-label="Downloads"
        >
          <div className={`relative w-8 h-7 rounded-lg flex items-center justify-center ${isDownloads ? 'bg-purple-500/15' : ''}`}>
            <Download size={20} className={isDownloads ? 'stroke-[2.4]' : 'stroke-[1.9]'} />
            {runningDownload ? (
              <span className="absolute -top-1 -right-2 px-1 rounded-full bg-[#9333ea] text-white text-[9px] font-black leading-tight ring-2 ring-[#090810]">
                {runningDownload.progress}%
              </span>
            ) : downloads.length > 0 ? (
              <span className="absolute -top-0.5 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-purple-600 text-white text-[9px] font-bold flex items-center justify-center ring-1 ring-[#090810]">
                {downloads.length}
              </span>
            ) : null}
          </div>
          <span className={`text-[11px] mt-0.5 tracking-tight ${isDownloads ? 'font-bold text-[#a855f7]' : 'font-medium'}`}>
            Downloads
          </span>
        </button>

        {/* 5. More */}
        <button
          type="button"
          onClick={() => navigate('/me')}
          className={`flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isMore ? 'text-[#a855f7]' : 'text-neutral-400 hover:text-neutral-200'
          }`}
          aria-label="More"
        >
          <div className={`relative w-8 h-7 rounded-lg flex items-center justify-center ${isMore ? 'bg-purple-500/15' : ''}`}>
            <Menu size={20} className={isMore ? 'stroke-[2.4]' : 'stroke-[1.9]'} />
          </div>
          <span className={`text-[11px] mt-0.5 tracking-tight ${isMore ? 'font-bold text-[#a855f7]' : 'font-medium'}`}>
            More
          </span>
        </button>
      </div>
    </nav>
  );
}

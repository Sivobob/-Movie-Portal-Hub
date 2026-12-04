import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Clapperboard, Tv, Search, Bookmark, User } from 'lucide-react';

interface AndroidBottomNavProps {
  activeCategory?: string | null;
  onSelectCategory?: (category: string | null) => void;
}

const SCROLL_DELTA_THRESHOLD = 10;
const TOP_VISIBLE_THRESHOLD = 48;

export default function AndroidBottomNav({
  activeCategory: _activeCategory,
  onSelectCategory,
}: AndroidBottomNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const pathname = location.pathname;
  const categoryParam = searchParams.get('category');
  const isHiddenRoute =
    pathname === '/admin' || pathname === '/settings' || pathname === '/search';

  const [isVisible, setIsVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const tickingRef = useRef(false);

  useEffect(() => {
    const getScrollTop = () => {
      const rootEl = document.getElementById('root');
      const docScroll = document.scrollingElement?.scrollTop ?? 0;
      return Math.max(
        0,
        window.scrollY ||
          document.documentElement.scrollTop ||
          docScroll ||
          (rootEl ? rootEl.scrollTop : 0)
      );
    };

    lastScrollYRef.current = getScrollTop();
    setIsVisible(true);

    if (isHiddenRoute) return;

    const rootEl = document.getElementById('root');

    const updateVisibility = () => {
      tickingRef.current = false;
      const currentY = getScrollTop();

      if (currentY <= TOP_VISIBLE_THRESHOLD) {
        lastScrollYRef.current = currentY;
        setIsVisible(true);
        return;
      }

      const delta = currentY - lastScrollYRef.current;
      if (Math.abs(delta) < SCROLL_DELTA_THRESHOLD) {
        return;
      }

      lastScrollYRef.current = currentY;
      setIsVisible(delta < 0);
    };

    const handleScroll = () => {
      if (!tickingRef.current) {
        tickingRef.current = true;
        window.requestAnimationFrame(updateVisibility);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    rootEl?.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      rootEl?.removeEventListener('scroll', handleScroll);
      tickingRef.current = false;
    };
  }, [isHiddenRoute, pathname, location.search]);

  // Hide bottom bar on Admin, Settings, Search routes
  if (isHiddenRoute) {
    return null;
  }

  const isHome = pathname === '/' && !categoryParam;
  const isSeries = pathname === '/' && (categoryParam === 'Series' || categoryParam === 'FreshEpisodes');
  const isMovies =
    pathname === '/' &&
    Boolean(categoryParam) &&
    categoryParam !== 'Series' &&
    categoryParam !== 'FreshEpisodes';
  const isSearch = pathname === '/search';
  const isMyList = pathname === '/my-list';
  const isProfile = pathname === '/me' || pathname === '/downloads';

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

  const tabs = [
    {
      key: 'home',
      label: 'Home',
      active: isHome,
      onClick: goHome,
      icon: Home,
    },
    {
      key: 'movies',
      label: 'Movies',
      active: isMovies,
      onClick: goMovies,
      icon: Clapperboard,
    },
    {
      key: 'series',
      label: 'Series',
      active: isSeries,
      onClick: goSeries,
      icon: Tv,
    },
    {
      key: 'search',
      label: 'Search',
      active: isSearch,
      onClick: () => navigate('/search'),
      icon: Search,
    },
    {
      key: 'my-list',
      label: 'My List',
      active: isMyList,
      onClick: () => navigate('/my-list'),
      icon: Bookmark,
    },
    {
      key: 'profile',
      label: 'Profile',
      active: isProfile,
      onClick: () => navigate('/me'),
      icon: User,
    },
  ];

  return (
    <nav
      aria-label="Primary Navigation"
      className={`fixed bottom-0 left-0 right-0 z-40 rounded-t-3xl bg-[#070709]/95 border-t border-white/15 backdrop-blur-xl px-1.5 sm:px-6 pt-2 pb-[max(0.55rem,env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(0,0,0,0.8)] select-none will-change-transform transition-transform duration-300 ease-in-out ${
        isVisible ? 'translate-y-0' : 'translate-y-[calc(100%+16px)] pointer-events-none'
      }`}
    >
      <div className="max-w-3xl mx-auto grid grid-cols-6 items-center text-center">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={tab.onClick}
              aria-label={tab.label}
              className={`relative min-w-0 w-full flex flex-col items-center justify-center min-h-[46px] py-1 px-0.5 rounded-xl transition-colors cursor-pointer active:scale-95 ${
                tab.active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Icon
                size={20}
                className={`shrink-0 ${
                  tab.active
                    ? tab.key === 'home'
                      ? 'fill-white stroke-white stroke-[2]'
                      : 'stroke-white stroke-[2.3]'
                    : 'stroke-[1.85]'
                }`}
              />
              <span
                className={`text-[10px] sm:text-[11px] mt-1 tracking-tight leading-none whitespace-nowrap truncate max-w-full ${
                  tab.active ? 'font-bold text-white' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

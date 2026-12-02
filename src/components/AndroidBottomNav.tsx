import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Clapperboard, Tv, Bookmark, User } from 'lucide-react';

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

  const pathname = location.pathname;
  const categoryParam = searchParams.get('category');

  // Hide bottom bar on Admin, Settings, Search routes
  if (pathname === '/admin' || pathname === '/settings' || pathname === '/search') {
    return null;
  }

  const isHome = pathname === '/' && !categoryParam;
  const isSeries = pathname === '/' && (categoryParam === 'Series' || categoryParam === 'FreshEpisodes');
  const isMovies =
    pathname === '/' &&
    Boolean(categoryParam) &&
    categoryParam !== 'Series' &&
    categoryParam !== 'FreshEpisodes';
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
      className="fixed bottom-0 left-0 right-0 z-40 rounded-t-3xl bg-[#070709]/95 border-t border-white/15 backdrop-blur-xl px-2 sm:px-6 pt-2 pb-[max(0.55rem,env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(0,0,0,0.8)] select-none"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-5 items-center text-center">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={tab.onClick}
              aria-label={tab.label}
              className={`relative flex flex-col items-center justify-center min-h-[46px] py-1 px-1 rounded-xl transition-colors cursor-pointer active:scale-95 ${
                tab.active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Icon
                size={21}
                className={
                  tab.active
                    ? tab.key === 'home'
                      ? 'fill-white stroke-white stroke-[2]'
                      : 'stroke-white stroke-[2.3]'
                    : 'stroke-[1.85]'
                }
              />
              <span
                className={`text-[11px] mt-1 tracking-tight ${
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

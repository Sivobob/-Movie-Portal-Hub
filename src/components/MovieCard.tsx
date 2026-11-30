import React, { memo } from 'react';
import { motion } from 'framer-motion';
import PosterImage from './PosterImage';
import { getVisibleQualityBadge } from '../utils/qualityBadge';

const MovieCard = memo(({
  movie,
  onClick,
  loading = 'eager',
}: {
  movie: any;
  onClick: () => void;
  loading?: 'lazy' | 'eager';
}) => {
  const qualityBadge = getVisibleQualityBadge(movie);
  const isSeries = Boolean(movie?.seasons && movie.seasons.length > 0);
  const releaseYear = movie?.releaseYear || movie?.year;

  return (
    <motion.div
      className="flex flex-col cursor-pointer group touch-pan-y select-none"
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
    >
      <div className="relative rounded-xl overflow-hidden aspect-[2/3] shadow-lg shadow-black/50 border border-white/10 group-hover:border-purple-500/60 bg-[#12101a] transition-colors">
        <PosterImage
          posterUrl={movie.posterUrl}
          backdropUrl={movie.backdropUrl}
          title={movie.title}
          year={releaseYear}
          width={420}
          alt={movie.title}
          loading={loading}
          isSeries={isSeries}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />

        {qualityBadge && (
          <div className="absolute top-2 right-2 bg-black/85 border border-purple-500/40 text-purple-300 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider shadow z-10">
            {qualityBadge}
          </div>
        )}
      </div>

      <div className="mt-1.5 px-0.5 min-w-0">
        <h3 className="text-white text-xs sm:text-[13px] font-semibold truncate group-hover:text-purple-300 transition-colors leading-snug">
          {movie.title}
        </h3>
        <p className="text-neutral-400 text-[11px] font-medium truncate mt-0.5">
          {releaseYear ? String(releaseYear) : movie.displayCategory || (isSeries ? 'Series' : 'Movie')}
        </p>
      </div>
    </motion.div>
  );
});

export default MovieCard;

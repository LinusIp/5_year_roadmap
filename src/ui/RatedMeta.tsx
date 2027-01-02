import { StarRating } from './StarRating.tsx';

/** A row's meta line with the item's rating at its end (ATLAS-STAR-RATING), for a row with no type tile. */
export function RatedMeta({ text, quality }: { text: string; quality: number | undefined }) {
  if (quality === undefined) return <>{text}</>;
  return (
    <span className="whitespace-normal">
      {text}{' '}
      <span className="inline-block align-middle">
        <StarRating value={quality} size="sm" />
      </span>
    </span>
  );
}

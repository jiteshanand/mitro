import { useState } from "react";

const STARS = [1, 2, 3, 4, 5];

interface ReadOnlyProps {
  readOnly: true;
  avgRating: number;
  count: number;
}

interface InteractiveProps {
  readOnly?: false;
  value: number | null;
  onRate: (rating: number) => Promise<void> | void;
}

export function StarRating(props: ReadOnlyProps | InteractiveProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (props.readOnly) {
    const { avgRating, count } = props;
    return (
      <span className="star-rating star-rating--readonly" title={count === 0 ? "No ratings yet" : `${avgRating.toFixed(1)} / 5`}>
        {STARS.map((star) => (
          <span key={star} className={`star ${star <= Math.round(avgRating) ? "star--filled" : ""}`}>
            ★
          </span>
        ))}
        {count > 0 && <span className="star-rating__count">({count})</span>}
      </span>
    );
  }

  const { value, onRate } = props;
  const displayValue = hovered ?? value ?? 0;

  const handleClick = async (star: number) => {
    setSubmitting(true);
    try {
      await onRate(star);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <span className="star-rating star-rating--interactive" onMouseLeave={() => setHovered(null)}>
      {STARS.map((star) => (
        <button
          key={star}
          type="button"
          className={`star star-btn ${star <= displayValue ? "star--filled" : ""}`}
          disabled={submitting}
          onMouseEnter={() => setHovered(star)}
          onClick={() => handleClick(star)}
          aria-label={`Rate ${star} star${star === 1 ? "" : "s"}`}
        >
          ★
        </button>
      ))}
      {value != null && <span className="star-rating__count">You rated {value}/5</span>}
    </span>
  );
}

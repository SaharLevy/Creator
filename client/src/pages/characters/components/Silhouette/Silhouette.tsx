/** Stands in for a character's face until its first sheet lands. Takes the text colour. */
export function Silhouette() {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 200" preserveAspectRatio="xMidYMax meet">
      <circle cx="80" cy="82" r="30" fill="currentColor" />
      <path d="M26 200 C28 142 52 120 80 120 C108 120 132 142 134 200 Z" fill="currentColor" />
    </svg>
  );
}

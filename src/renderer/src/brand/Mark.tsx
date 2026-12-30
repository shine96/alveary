/** 品牌标志。几何与 resources/brand/alveary-mark.svg 相同，颜色随主题变化。最小 24px。 */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <polygon
        points="32.00,4.00 56.25,18.00 56.25,46.00 32.00,60.00 7.75,46.00 7.75,18.00"
        fill="none"
        stroke="var(--mark-line)"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <g stroke="var(--mark-line)" strokeWidth="1.6" strokeLinejoin="round">
        <polygon
          points="32.00,9.50 41.09,14.75 41.09,25.25 32.00,30.50 22.91,25.25 22.91,14.75"
          fill="var(--honey)"
        />
        <polygon
          points="21.61,27.50 30.70,32.75 30.70,43.25 21.61,48.50 12.52,43.25 12.52,32.75"
          fill="var(--mark-wax)"
        />
        <polygon
          points="42.39,27.50 51.48,32.75 51.48,43.25 42.39,48.50 33.30,43.25 33.30,32.75"
          fill="var(--mark-soft)"
        />
      </g>
      <circle cx="28.2" cy="16.4" r="1.5" fill="#FDF6E4" />
    </svg>
  );
}

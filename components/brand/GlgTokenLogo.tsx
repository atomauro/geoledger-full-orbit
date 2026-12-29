/* eslint-disable @next/next/no-img-element */
export function GlgTokenLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <img
      src="/glg-token.png"
      alt=""
      aria-hidden="true"
      width={256}
      height={256}
      className={`inline-block shrink-0 rounded-full object-contain align-[-0.15em] ${className}`}
    />
  );
}

const link = "underline underline-offset-2 text-white hover:text-[#e6bf5c]";

/**
 * "By …, you agree to our Terms and Privacy Policy." The links open in a new
 * tab so a half-filled form or an unposted photo isn't lost.
 */
export function LegalNote({ action, className = "" }: { action: string; className?: string }) {
  return (
    <p className={`text-xs leading-relaxed text-white/80 ${className}`}>
      By {action}, you agree to our{" "}
      <a href="/terms" target="_blank" rel="noopener" className={link}>Terms &amp; Conditions</a> and{" "}
      <a href="/privacy" target="_blank" rel="noopener" className={link}>Privacy Policy</a>.
    </p>
  );
}

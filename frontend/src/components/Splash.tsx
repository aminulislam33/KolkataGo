/** Logo screen, shown while a page that only works in the browser is loading. */
export function Splash() {
  return (
    <div
      role="status"
      aria-label="Loading Kolkata Go"
      className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F6F9FC] text-[#004B8D] text-[22px] font-extrabold"
    >
      <img src="/logo.webp" alt="" width={112} height={112} className="mb-3" />
      Kolkata Go
      <div className="mt-5 h-1 w-[120px] rounded bg-[#DBE5EE] overflow-hidden">
        <div className="splash-bar h-full rounded bg-[#004B8D]" />
      </div>
    </div>
  );
}

'use client';

export function PrintCardButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800"
    >
      Print Table Card
    </button>
  );
}

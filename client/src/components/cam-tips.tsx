// Little pop-ups that walk a first-time guest around the camera, one button at
// a time. Phones have no hover, so these are shown rather than discovered.
import { useState } from "react";
import { remember } from "@/lib/cam";

const TIPS = [
  { id: "filter", text: "The film filter is on. Tap here for original colours." },
  { id: "shutter", text: "Tap for a photo. Press and hold for a video." },
  { id: "upload", text: "Post a photo or video already on your phone." },
  { id: "flip", text: "Switch between the front and back camera." },
  { id: "gallery", text: "See everyone's shots from tonight." },
] as const;

export type CamTipId = (typeof TIPS)[number]["id"];

export function useCamTips() {
  const [step, setStep] = useState(() => (remember.get("cam-tips-seen") ? -1 : 0));
  const close = () => {
    setStep(-1);
    remember.set("cam-tips-seen", "1");
  };
  return {
    current: TIPS[step]?.id as CamTipId | undefined,
    step,
    next: () => (step + 1 < TIPS.length ? setStep(step + 1) : close()),
    close,
    replay: () => setStep(0),
  };
}

const PLACES = {
  "above-left": { box: "bottom-full left-0 mb-3", arrow: "-bottom-1.5 left-5" },
  "above-center": { box: "bottom-full left-1/2 -translate-x-1/2 mb-3", arrow: "-bottom-1.5 left-1/2 -ml-1.5" },
  "above-right": { box: "bottom-full right-0 mb-3", arrow: "-bottom-1.5 right-5" },
  "below-right": { box: "top-full right-0 mt-3", arrow: "-top-1.5 right-5" },
};

/** Put inside a `relative` element, next to the button it explains. */
export function CamTip({ id, place, tips }: { id: CamTipId; place: keyof typeof PLACES; tips: ReturnType<typeof useCamTips> }) {
  if (tips.current !== id) return null;
  const { box, arrow } = PLACES[place];
  const last = tips.step === TIPS.length - 1;
  return (
    <div role="dialog" aria-label="Camera tip" className={`absolute z-30 w-56 rounded-xl bg-white text-black p-3 text-left shadow-2xl ${box}`}>
      <span className={`absolute w-3 h-3 rotate-45 bg-white ${arrow}`} />
      <p className="text-sm font-medium leading-snug">{TIPS[tips.step].text}</p>
      <div className="flex items-center justify-between mt-2">
        <span className="text-[11px] text-black/50">{tips.step + 1} of {TIPS.length}</span>
        <span className="flex items-center gap-3">
          {!last && (
            <button type="button" onClick={tips.close} className="text-xs text-black/60 underline">Skip</button>
          )}
          <button type="button" onClick={tips.next} className="rounded-full bg-black text-white text-xs font-bold px-3.5 py-1.5">
            {last ? "Got it" : "Next"}
          </button>
        </span>
      </div>
    </div>
  );
}

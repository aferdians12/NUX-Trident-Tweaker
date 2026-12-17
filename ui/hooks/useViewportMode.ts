import { useEffect, useState } from "react";

export type ViewportMode =
  | "phone-portrait"
  | "phone-landscape"
  | "small-tablet"
  | "desktop";

export interface ViewportInfo {
  mode: ViewportMode;
  width: number;
  height: number;
  isTouchLayout: boolean;
  isPhone: boolean;
  isLandscape: boolean;
}

export function classifyViewport(width: number, height: number): ViewportMode {
  if (width >= 1024) return "desktop";
  if (width > height && height <= 560) return "phone-landscape";
  if (width < 768 && height >= width) return "phone-portrait";
  return "small-tablet";
}

export function useViewportMode(): ViewportInfo {
  const getSnapshot = (): ViewportInfo => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1440;
    const h = typeof window !== "undefined" ? window.innerHeight : 900;
    const mode = classifyViewport(w, h);
    return {
      mode,
      width: w,
      height: h,
      isTouchLayout: mode !== "desktop",
      isPhone: mode === "phone-portrait" || mode === "phone-landscape",
      isLandscape: w > h,
    };
  };

  const [info, setInfo] = useState<ViewportInfo>(getSnapshot);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setInfo(getSnapshot());
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  return info;
}

import * as React from "react";
import { isMobileAppExperience } from "@/lib/nativeApp";

const MOBILE_BREAKPOINT = 768;
/** Match Tailwind `lg` — wide grade tables need cards below this width. */
export const TABLET_BREAKPOINT = 1024;

export function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < breakpoint);
    };
    mql.addEventListener("change", onChange);
    setIsMobile(window.innerWidth < breakpoint);
    return () => mql.removeEventListener("change", onChange);
  }, [breakpoint]);

  return !!isMobile;
}

/** Cards instead of wide tables: installed app/PWA or viewport below `lg`. */
export function useCardListLayout() {
  const narrow = useIsMobile(TABLET_BREAKPOINT);
  return isMobileAppExperience() || narrow;
}

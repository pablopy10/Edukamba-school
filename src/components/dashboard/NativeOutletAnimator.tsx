import { useOutlet, useLocation, useNavigationType } from "react-router-dom";
import { isDashboardRouteBlockedOnNative, isMobileAppExperience } from "@/lib/nativeApp";
import { cn } from "@/lib/utils";
import { SchoolModuleAccessGate } from "@/components/SchoolModuleAccessGate";
import { ContinueOnComputer } from "@/components/native/ContinueOnComputer";
import { useUserRole } from "@/hooks/useUserRole";

/**
 * Na app Capacitor: animação tipo push/pop nativo (forward = entra da direita; back = da esquerda).
 * Na web não anima — sai o outlet normal para não interferir com desktop.
 */
export function NativeOutletAnimator() {
  const outlet = useOutlet();
  const location = useLocation();
  const navigationType = useNavigationType();
  const native = isMobileAppExperience();
  const { role, loading } = useUserRole();

  if (native && !loading && isDashboardRouteBlockedOnNative(location.pathname, role)) {
    return <ContinueOnComputer pathname={location.pathname} />;
  }

  if (!native) {
    return <SchoolModuleAccessGate>{outlet}</SchoolModuleAccessGate>;
  }

  const isPop = navigationType === "POP";

  return (
    <div className="relative min-h-[1px] w-full overflow-x-hidden">
      <div
        // Só o pathname: limpar `?to=` no chat (replace) não pode remontar a página,
        // senão a conversa aberta a partir de Professores perde-se.
        key={location.pathname}
        className={cn(
          "will-change-transform",
          isPop ? "animate-edu-page-enter-back" : "animate-edu-page-enter-forward",
        )}
      >
        <SchoolModuleAccessGate>{outlet}</SchoolModuleAccessGate>
      </div>
    </div>
  );
}

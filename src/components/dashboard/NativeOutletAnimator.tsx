import { useRef, type ReactNode } from "react";
import { useOutlet, useLocation, useNavigationType } from "react-router-dom";
import { isDashboardRouteBlockedOnNative, isMobileAppExperience } from "@/lib/nativeApp";
import { cn } from "@/lib/utils";
import { SchoolModuleAccessGate } from "@/components/SchoolModuleAccessGate";
import { ContinueOnComputer } from "@/components/native/ContinueOnComputer";
import { useUserRole } from "@/hooks/useUserRole";
import { readPendingChatTo } from "@/lib/directChat";

function openingChatThread(pathname: string, search: string): boolean {
  if (pathname !== "/chat") return false;
  return Boolean(new URLSearchParams(search).get("to") || readPendingChatTo());
}

function NativeAnimatedPage({
  isPop,
  skipEnter,
  children,
}: {
  isPop: boolean;
  skipEnter: boolean;
  children: ReactNode;
}) {
  // Congela a decisão no primeiro paint: limpar `?to=` não pode disparar a animação da página.
  const skipPageEnter = useRef(skipEnter).current;

  return (
    <div
      className={cn(
        "will-change-transform",
        !skipPageEnter && (isPop ? "animate-edu-page-enter-back" : "animate-edu-page-enter-forward"),
      )}
    >
      {children}
    </div>
  );
}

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
      <NativeAnimatedPage
        // Só o pathname: limpar `?to=` no chat (replace) não pode remontar a página,
        // senão a conversa aberta a partir de Professores perde-se.
        key={location.pathname}
        isPop={isPop}
        skipEnter={openingChatThread(location.pathname, location.search)}
      >
        <SchoolModuleAccessGate>{outlet}</SchoolModuleAccessGate>
      </NativeAnimatedPage>
    </div>
  );
}

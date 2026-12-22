import { useState, useEffect, useRef, type TouchEvent } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  VIEWPORT_RESIZE_DEBOUNCE_MS,
  isMobileViewport,
} from "../lib/breakpoints";
import {
  LayoutDashboard,
  List,
  User,
  FileText,
  Scale,
  ChevronLeft,
  X,
  KeyRound,
} from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { VoiceMicButton } from "./voice/VoiceMicButton";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  unreadCount?: number;
  onResetUnread?: () => void;
}

const SIDEBAR_SWIPE_DISTANCE_PX = 64;
const SIDEBAR_SWIPE_VELOCITY_PX_PER_MS = 0.35;

export default function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onMobileClose,
  unreadCount = 0,
  onResetUnread,
}: SidebarProps) {
  const navigate = useNavigate();
  const [isMobile, setIsMobile] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileOpenerRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  function handleTouchStart(event: TouchEvent<HTMLElement>) {
    if (!mobileOpen || event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  }

  function handleTouchEnd(event: TouchEvent<HTMLElement>) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || !mobileOpen) return;

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const elapsed = Math.max(1, Date.now() - start.time);
    const isHorizontal = Math.abs(deltaX) > Math.abs(deltaY);
    const isFastEnough = Math.abs(deltaX) / elapsed >= SIDEBAR_SWIPE_VELOCITY_PX_PER_MS;

    if (isHorizontal && deltaX < 0 && (Math.abs(deltaX) >= SIDEBAR_SWIPE_DISTANCE_PX || isFastEnough)) {
      onMobileClose();
    }
  }

  useEffect(() => {
    let debounceId: ReturnType<typeof setTimeout> | undefined;

    const syncMobileState = () => {
      const mobile = isMobileViewport();
      setIsMobile((prev) => (prev === mobile ? prev : mobile));
    };

    const handleResize = () => {
      clearTimeout(debounceId);
      debounceId = setTimeout(syncMobileState, VIEWPORT_RESIZE_DEBOUNCE_MS);
    };

    syncMobileState();
    window.addEventListener("resize", handleResize);

    return () => {
      clearTimeout(debounceId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Toggle inert on the sidebar when the mobile drawer is closed so that
  // focusable descendants are excluded from keyboard tab order.
  useEffect(() => {
    if (!sidebarRef.current) return;
    const shouldBeInert = isMobile && !mobileOpen;
    if (shouldBeInert) {
      sidebarRef.current.setAttribute("inert", "");
    } else {
      sidebarRef.current.removeAttribute("inert");
    }
  }, [isMobile, mobileOpen]);

  // Escape key support
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onMobileClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen, onMobileClose]);

  // Move focus into the drawer on open, trap it while open, and return focus
  // to the control that opened the drawer after it closes.
  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;

    const focusableSelector =
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const getFocusableElements = () =>
      Array.from(sidebar.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => !element.hasAttribute("disabled") && element.getAttribute("aria-hidden") !== "true",
      );

    if (!mobileOpen) {
      mobileOpenerRef.current?.focus();
      mobileOpenerRef.current = null;
      return;
    }

    if (!sidebar.contains(document.activeElement)) {
      mobileOpenerRef.current = document.activeElement as HTMLElement | null;
    }

    const focusableElements = getFocusableElements();
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    firstElement?.focus();

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      if (focusableElements.length === 0) {
        e.preventDefault();
        return;
      }

      if (!sidebar.contains(document.activeElement)) {
        firstElement.focus();
        e.preventDefault();
        return;
      }

      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          lastElement.focus();
          e.preventDefault();
        }
      } else {
        if (document.activeElement === lastElement) {
          firstElement.focus();
          e.preventDefault();
        }
      }
    };

    window.addEventListener("keydown", handleTab);
    return () => window.removeEventListener("keydown", handleTab);
  }, [mobileOpen]);

  const navItems = [
    { to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/app/streams", label: "Streams", icon: List },
    { to: "/app/recipient", label: "Recipient", icon: User },
    { to: "/app/admin/keys", label: "API Keys", icon: KeyRound },
  ];

  const utilityItems = [
    { href: "https://docs.fluxora.xyz", label: "Documentation", icon: FileText, external: true },
    { href: "https://fluxora.xyz/legal", label: "Legal", icon: Scale, external: true },
  ];

  return (
    <>
      {/* Backdrop for mobile */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity duration-300 md:hidden",
          mobileOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
        onClick={onMobileClose}
        aria-hidden="true"
      />

      {/* Sidebar Drawer */}
      <aside
        ref={sidebarRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        id="app-sidebar"
        className={cn(
          "fixed left-0 top-0 z-50 h-screen bg-[var(--surface)] border-r border-[var(--border)] transition-all duration-300 ease-in-out flex flex-col",
          // Mobile state
          "max-md:w-[280px] max-md:shadow-xl",
          mobileOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full",
          // Desktop state
          "md:translate-x-0",
          collapsed ? "md:w-20" : "md:w-64"
        )}
        role="navigation"
        aria-label="Primary navigation"
      >
        <div className="flex flex-col h-full py-4">
          {/* Header / Logo */}
          <div className="flex items-center justify-between px-6 mb-6">
            <button
              onClick={() => {
                navigate("/");
                onMobileClose();
              }}
              className="flex items-center gap-3 group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-lg"
              aria-label="Fluxora home"
            >
              <div className="w-8 h-8 rounded-lg bg-gradient-to-b from-[var(--color-accent-primary)] to-[var(--color-accent-primary-dark)] flex items-center justify-center text-white font-bold shadow-lg shadow-[var(--color-accent-primary)]/20 group-hover:scale-105 transition-transform">
                F
              </div>
              <span
                className={cn(
                  "text-lg font-bold text-[var(--text)] transition-opacity duration-300",
                  collapsed ? "md:opacity-0 md:w-0" : "opacity-100"
                )}
              >
                Fluxora
              </span>
            </button>

            {/* Mobile Close Button */}
            <button
              onClick={onMobileClose}
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-md"
              aria-label="Close sidebar"
            >
              <X className="icon-sm" />
            </button>
          </div>

          <div className="h-px bg-[var(--border)] mx-4 mb-4" />

          {/* Main Navigation */}
          <nav className="flex-1 px-3 space-y-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => {
                  onMobileClose();
                  if (item.to === "/app/recipient") {
                    onResetUnread?.();
                  }
                }}
                aria-current="page"
                className={({ isActive }) =>
                  cn(
                    "relative flex items-center gap-3 px-3 py-2.5 rounded-lg font-medium transition-all group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                    isActive
                      ? "bg-[var(--accent)]/10 text-[var(--accent)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text)]"
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {/* Active Indicator (Design Spec 4.2) */}
                    <div 
                      className={cn(
                        "absolute left-0 top-1 bottom-1 w-[3px] bg-[var(--accent)] rounded-r-full transition-opacity duration-200",
                        isActive ? "opacity-100" : "opacity-0"
                      )} 
                    />
                    <item.icon
                      className={cn(
                        "icon-sm flex-shrink-0 transition-colors",
                        isActive ? "text-[var(--accent)]" : "group-hover:text-[var(--text)]"
                      )}
                    />
                    <span
                      className={cn(
                        "transition-opacity duration-300 whitespace-nowrap",
                        collapsed ? "md:opacity-0 md:w-0" : "opacity-100"
                      )}
                    >
                      {item.label}
                    </span>
                    {item.to === "/app/recipient" && unreadCount > 0 && (
                      <span
                        data-testid="in-page-unread-badge"
                        className={cn(
                          "ml-auto flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--color-danger)] text-white text-[11px] font-bold leading-none shadow-sm transition-opacity duration-200",
                          collapsed ? "md:hidden" : "opacity-100"
                        )}
                        aria-label={`${unreadCount > 9 ? "More than 9" : unreadCount} unread events`}
                      >
                        {unreadCount > 9 ? "9+" : unreadCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          {/* Utility / Bottom Links */}
          <div className="mt-auto px-3 space-y-1">
            <div className="h-px bg-[var(--border)] mx-1 my-4" />
            
            {utilityItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                {...(item.external && { target: "_blank", rel: "noopener noreferrer" })}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-[var(--muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text)] transition-all group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <item.icon className="icon-sm flex-shrink-0 group-hover:text-[var(--text)]" />
                <span
                  className={cn(
                    "transition-opacity duration-300 whitespace-nowrap",
                    collapsed ? "md:opacity-0 md:w-0" : "opacity-100"
                  )}
                >
                  {item.label}
                </span>
              </a>
            ))}

            {/* Voice Control Motor Accessibility Button */}
            <div className="pt-2">
              <VoiceMicButton variant="sidebar" />
            </div>

            {/* Desktop Collapse Toggle */}
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden md:flex w-full items-center gap-3 px-3 py-3 mt-2 min-h-[44px] min-w-[44px] text-[var(--muted)] hover:text-[var(--accent)] transition-all group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-lg"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              aria-controls="app-sidebar"
            >
              <ChevronLeft
                className={cn(
                  "icon-sm transition-transform duration-300",
                  collapsed ? "rotate-180" : "rotate-0"
                )}
              />
              <span
                className={cn(
                  "transition-opacity duration-300 font-medium",
                  collapsed ? "opacity-0 w-0" : "opacity-100"
                )}
              >
                Collapse
              </span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

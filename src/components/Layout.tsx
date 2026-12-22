import { useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import ConnectWalletModal from "./ConnectWalletModal";
import Footer from "./Footer";
import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal";
import { InstallPWABanner } from "./InstallPWABanner";
import BackendStatusBanner from "./BackendStatusBanner";
import { useRouteFocus } from "../hooks/useRouteFocus";
import {
  ColorBlindSimulationProvider,
  ColorBlindToggle,
} from "./colorBlindSimulation";
import { IS_DEV } from "../utils/env";
import { useAdminSession } from "../context/AdminSessionContext";
import "./Layout.css";

/**
 * Handle clicks on the skip-link. JSDOM (used by Vitest) does not implement
 * the browser's native fragment-navigation focus behaviour, so we explicitly
 * move focus to <main> here. In real browsers this also makes focus work for
 * users who keyboard-navigate via Enter on a fragment link, which some
 * browsers skip for non-form targets.
 */
function handleSkipLinkClick(event: React.MouseEvent<HTMLAnchorElement>) {
  const main = document.getElementById("main-content");
  if (!main) return;
  event.preventDefault();
  main.focus();
  if (typeof main.scrollIntoView === "function") {
    main.scrollIntoView();
  }
}

type NavItem = { to: string; label: string; shortLabel: string };

const NAV_ITEMS: NavItem[] = [
  { to: "/app", label: "Dashboard", shortLabel: "D" },
  { to: "/app/streams", label: "Streams", shortLabel: "S" },
  { to: "/app/recipient", label: "Recipient", shortLabel: "R" },
  { to: "/app/admin/keys", label: "API Keys", shortLabel: "K" },
];

export default function Layout() {
  const location = useLocation();
  const { hasAdminKey } = useAdminSession();

  const navItems: NavItem[] = hasAdminKey
    ? [...NAV_ITEMS, { to: "/app/admin", label: "Admin", shortLabel: "A" }]
    : NAV_ITEMS;

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const connectBtnRef = useRef<HTMLButtonElement>(null);

  // Move focus to the new page heading or main region on every route change
  // so keyboard and screen-reader users are not stranded at the previous
  // page's element after navigation. Back/forward navigations are also covered
  // because React Router updates location.key on every history change.
  useRouteFocus({ mainContentId: "main-content" });

  const showFooter = !location.pathname.includes("/treasurypage");

  const closeMobileSidebar = () => setIsMobileSidebarOpen(false);

  const handleCloseModal = () => {
    setIsModalOpen(false);
    connectBtnRef.current?.focus();
  };

  return (
    <div>
      <a href="#main-content" className="skip-link" onClick={handleSkipLinkClick}>Skip to main content</a>
      <BackendStatusBanner />
      <InstallPWABanner />
      <div
        className={[
          "app-layout",
          isSidebarCollapsed && "is-collapsed",
          isMobileSidebarOpen && "is-mobile-open",
        ]
          .filter(Boolean)
          .join(" ")}
      >
      <div className="app-layout__body">
        {/* SIDEBAR */}
        <aside
          id="app-sidebar"
          className="app-sidebar"
          aria-label="Primary navigation"
          role="navigation"
        >
          <div className="app-sidebar-header">
            <div className="app-logo">
              {isSidebarCollapsed ? "Fx" : "Fluxora"}
            </div>

            <button
              type="button"
              className="app-sidebar-toggle"
              onClick={() => setIsSidebarCollapsed((p) => !p)}
              aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!isSidebarCollapsed}
              aria-controls="app-sidebar"
            >
              <span
                className={`app-toggle-chevron ${
                  isSidebarCollapsed ? "is-rotated" : ""
                }`}
              >
                <svg viewBox="0 0 24 24">
                  <path
                    d="M15 19l-7-7 7-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </button>
          </div>

          {/* NAV */}
          <nav className="app-nav" aria-label="Main navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/app"}
                className={({ isActive }) =>
                  `app-nav-link ${isActive ? "is-active" : ""}`
                }
                onClick={closeMobileSidebar}
              >
                <span className="app-nav-badge">{item.shortLabel}</span>
                <span className="app-nav-label">{item.label}</span>
              </NavLink>
            ))}
          </nav>

          {/* CTA */}
          <button
            ref={connectBtnRef}
            className="app-connect-button"
            onClick={() => setIsModalOpen(true)}
            aria-haspopup="dialog"
            aria-label="Connect wallet"
          >
            <span className="app-connect-label">Connect wallet</span>
          </button>
        </aside>

        {/* CONTENT */}
        <div className="app-content-area">
          <header className="app-mobile-topbar">
            <button
              className="app-mobile-menu-btn"
              onClick={() => setIsMobileSidebarOpen((p) => !p)}
              aria-label="Toggle menu"
              aria-expanded={isMobileSidebarOpen}
              aria-controls="app-sidebar"
            >
              <span />
              <span />
              <span />
            </button>

            <div className="app-mobile-title">Fluxora</div>
          </header>

          <main
            id="main-content"
            className="app-main"
            aria-label="Main content"
            // tabIndex={-1} makes the skip-link target programmatically focusable
            // (activated by `Tab` and by clicking the `#main-content` fragment
            // link) — required for the WCAG 2.4.1 bypass-block pattern that
            // /connect-wallet and /app/* relies on.
            tabIndex={-1}
          >
            <ColorBlindSimulationProvider>
              {IS_DEV && <ColorBlindToggle />}
              <Outlet />
            </ColorBlindSimulationProvider>
          </main>

          {showFooter && <Footer />}
        </div>
      </div>

      {/* BACKDROP */}
      <button
        className="app-sidebar-backdrop"
        onClick={closeMobileSidebar}
        aria-label="Close sidebar"
        type="button"
      />

      {/* MODAL */}
      <ConnectWalletModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onConnectFreighter={handleCloseModal}
        onConnectAlbedo={handleCloseModal}
        onConnectWalletConnect={handleCloseModal}
      />
      <KeyboardShortcutsModal />
      </div>
    </div>
  );
}
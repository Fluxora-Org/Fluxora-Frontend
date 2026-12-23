import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import {
  lazy,
  type ComponentType,
  type ReactElement,
  useEffect,
  useState,
} from "react";
import ApiVersionGuard from "./components/ApiVersionGuard";
import Layout from "./components/Layout";
import AppNavbar from "./components/navigation/AppNavbar";
import ErrorBoundary from "./components/ErrorBoundary";
import RequireWallet from "./components/RequireWallet";
import RequireWalletAction from "./components/RequireWalletAction";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import { ThemeProvider } from "./theme/ThemeProvider";
import { ToastProvider } from "./components/toast/ToastProvider";
import { VoiceCommandPanel } from "./components/voice/VoiceCommandPanel";
import { VoiceConfirmModal } from "./components/voice/VoiceConfirmModal";
import { VoiceProvider } from "./components/voice/VoiceContext";
import { WalletProvider } from "./components/wallet-connect/Walletcontext";
import { AdminSessionProvider } from "./context/AdminSessionContext";
import { BackendSessionProvider } from "./components/wallet-connect/BackendSessionProvider";
import WalletConnectionNotice from "./components/wallet-connect/WalletConnectionNotice";
import OfflineStatusNotice from "./components/OfflineStatusNotice";
import { BackendHealthProvider } from "./hooks/useBackendHealth";
import { I18nProvider } from "./i18n";
import { useServiceWorkerUpdate } from "./hooks/useServiceWorkerUpdate";
import { configError } from "./lib/config";
import ConnectWallet from "./pages/ConnectWallet";
import ErrorPage from "./pages/ErrorPage";
import Home from "./pages/Home";
import NotFound from "./pages/NotFound";
import { getRecipientRouteKey } from "./pages/recipientRouteKey";
import { IS_DEV } from "./utils/env";
import { AdminKeyProvider } from "./context/AdminKeyContext";
import PrivacySettings from "./pages/PrivacySettings";
import AdminAudit from "./pages/AdminAudit";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Streams = lazy(() => import("./pages/Streams"));
const StreamDetail = lazy(() => import("./pages/StreamDetail"));
const Recipient = lazy(() => import("./pages/Recipient"));
const TreasuryPage = lazy(() => import("./pages/TreasuryPage"));
const AdminConsole = lazy(() => import("./pages/AdminConsole"));
const AdminDlq = lazy(() => import("./pages/AdminDlq"));
const ApiKeys = lazy(() => import("./pages/ApiKeys"));
const EmbedStreamWidget = lazy(() => import("./pages/EmbedStreamWidget"));
const AdminJobsPage = lazy(() => import("./pages/AdminJobsPage"));

const EmptyStateDemo = IS_DEV
  ? lazy(() => import("./pages/EmptyStateDemo"))
  : () => null;

const ComponentGallery = IS_DEV
  ? lazy(() => import("./pages/dev/ComponentGallery"))
  : () => null;

function LegacyStreamRedirect() {
  const { streamId } = useParams();
  return (
    <Navigate
      to={streamId ? `/app/streams/${streamId}` : "/app/streams"}
      replace
    />
  );
}

function RecipientRoute() {
  const location = useLocation();
  return (
    <Recipient key={getRecipientRouteKey(location.pathname, location.search)} />
  );
}

function lazyAppRoute(
  element: ReactElement,
  load?: () => Promise<{ default: ComponentType }>,
) {
  return <RouteErrorBoundary load={load}>{element}</RouteErrorBoundary>;
}

function ServiceWorkerUpdateWatcher() {
  useServiceWorkerUpdate();
  return null;
}

export default function App() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // A deploy that replaces hashed route chunks invalidates the asset URLs the
  // browser may try to preload for the next navigation. If that request fails,
  // the route would otherwise render nothing (blank page). Vite surfaces the
  // miss as a `vite:preloadError` window event, so prompt the user to reload
  // and fetch the new asset URLs instead of leaving them stranded.
  useEffect(() => {
    const handlePreloadError = (e: Event) => {
      e.preventDefault();
      if (
        window.confirm(
          "A new version of the application is available. Reload to update?",
        )
      ) {
        window.location.reload();
      }
    };

    window.addEventListener("vite:preloadError", handlePreloadError);
    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
    };
  }, []);

  if (configError) {
    return (
      <BrowserRouter>
        <ErrorPage
          type="validation"
          headline="Configuration needs attention"
          errorMessage={`Fluxora cannot start safely. ${configError.message} Update your VITE_* variables and restart the development server or rebuild the application.`}
          primaryCtaText="Reload"
        />
      </BrowserRouter>
    );
  }

  const handleSidebarToggle = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  return (
    <ThemeProvider>
      <ApiVersionGuard />
      <I18nProvider>
        <BrowserRouter>
          <VoiceProvider>
            <WalletProvider>
              <ToastProvider>
                <ServiceWorkerUpdateWatcher />
                <AdminSessionProvider>
                  <BackendSessionProvider>
                    <AdminKeyProvider>
                      <BackendHealthProvider>
                        <a href="#main-content" className="skip-link">
                          Skip to content
                        </a>
                        <AppNavbar
                          onSidebarToggle={handleSidebarToggle}
                          isSidebarOpen={isSidebarOpen}
                        />
                        <WalletConnectionNotice />
                        <OfflineStatusNotice />

                        <ErrorBoundary>
                          <Routes>
                            <Route
                              path="/"
                              element={
                                <ErrorBoundary>
                                  <Home />
                                </ErrorBoundary>
                              }
                            />
                            <Route
                              path="/dashboard"
                              element={<Navigate to="/app" replace />}
                            />
                            <Route
                              path="/streams"
                              element={<Navigate to="/app/streams" replace />}
                            />
                            <Route
                              path="/streams/:streamId"
                              element={<LegacyStreamRedirect />}
                            />
                            <Route
                              path="/landing"
                              element={<Navigate to="/" replace />}
                            />
                            <Route
                              path="/app"
                              element={
                                <RequireWallet>
                                  <Layout />
                                </RequireWallet>
                              }
                            >
                              <Route
                                index
                                element={lazyAppRoute(
                                  <Dashboard />,
                                  () => import("./pages/Dashboard"),
                                )}
                              />
                              <Route
                                path="streams"
                                element={
                                  <RequireWalletAction>
                                    {lazyAppRoute(
                                      <Streams />,
                                      () => import("./pages/Streams"),
                                    )}
                                  </RequireWalletAction>
                                }
                              />
                              <Route
                                path="streams/:streamId"
                                element={
                                  <RequireWalletAction>
                                    {lazyAppRoute(
                                      <StreamDetail />,
                                      () => import("./pages/StreamDetail"),
                                    )}
                                  </RequireWalletAction>
                                }
                              />
                              <Route
                                path="recipient"
                                element={
                                  <RequireWalletAction>
                                    {lazyAppRoute(<RecipientRoute />)}
                                  </RequireWalletAction>
                                }
                              />
                              <Route
                                path="treasurypage"
                                element={lazyAppRoute(
                                  <TreasuryPage />,
                                  () => import("./pages/TreasuryPage"),
                                )}
                              />
                              <Route
                                path="admin"
                                element={lazyAppRoute(
                                  <AdminConsole />,
                                  () => import("./pages/AdminConsole"),
                                )}
                              />
                              <Route
                                path="privacy"
                                element={<PrivacySettings />}
                              />
                              <Route
                                path="admin/audit"
                                element={lazyAppRoute(<AdminAudit />)}
                              />
                              <Route
                                path="admin/dlq"
                                element={lazyAppRoute(
                                  <AdminDlq />,
                                  () => import("./pages/AdminDlq"),
                                )}
                              />
                              <Route
                                path="admin/keys"
                                element={lazyAppRoute(
                                  <ApiKeys />,
                                  () => import("./pages/ApiKeys"),
                                )}
                              />
                              <Route
                                path="admin/jobs"
                                element={
                                  <AdminKeyProvider>
                                    {lazyAppRoute(
                                      <AdminJobsPage />,
                                      () => import("./pages/AdminJobsPage"),
                                    )}
                                  </AdminKeyProvider>
                                }
                              />
                              <Route path="error" element={<ErrorPage />} />
                              {IS_DEV && (
                                <Route
                                  path="empty-state-demo"
                                  element={lazyAppRoute(
                                    <EmptyStateDemo />,
                                    () => import("./pages/EmptyStateDemo"),
                                  )}
                                />
                              )}
                              {IS_DEV && (
                                <Route
                                  path="component-gallery"
                                  element={lazyAppRoute(
                                    <ComponentGallery />,
                                    () =>
                                      import("./pages/dev/ComponentGallery"),
                                  )}
                                />
                              )}
                              {/* Nested catch-all: unmatched /app/* must render NotFound
                          instead of an empty Layout Outlet (blank page). */}
                              <Route path="*" element={<NotFound />} />
                            </Route>
                            <Route
                              path="/connect-wallet"
                              element={
                                <ErrorBoundary>
                                  <ConnectWallet />
                                </ErrorBoundary>
                              }
                            />
                            <Route
                              path="/embed/streams/:streamId"
                              element={
                                <ErrorBoundary>
                                  <EmbedStreamWidget />
                                </ErrorBoundary>
                              }
                            />
                            <Route
                              path="*"
                              element={
                                <ErrorBoundary>
                                  <NotFound />
                                </ErrorBoundary>
                              }
                            />
                          </Routes>
                        </ErrorBoundary>

                        {/* Voice Control Reference Panel & Destructive Action Modal */}
                        <VoiceCommandPanel />
                        <VoiceConfirmModal />
                      </BackendHealthProvider>
                    </AdminKeyProvider>
                  </BackendSessionProvider>
                </AdminSessionProvider>
              </ToastProvider>
            </WalletProvider>
          </VoiceProvider>
        </BrowserRouter>
      </I18nProvider>
    </ThemeProvider>
  );
}

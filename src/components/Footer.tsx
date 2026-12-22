import { Link } from 'react-router-dom';
import { useBackendHealth } from '../hooks/useBackendHealth';
import { useI18n } from '../i18n';
import './footer.css';

/**
 * Visually hidden span that communicates context to screen-reader users
 * without affecting the visible label. Used to announce that a link opens
 * in a new tab / leaves the application.
 */
function VisuallyHidden({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        position: 'absolute',
        width: '1px',
        height: '1px',
        padding: 0,
        margin: '-1px',
        overflow: 'hidden',
        clip: 'rect(0,0,0,0)',
        whiteSpace: 'nowrap',
        border: 0,
      }}
    >
      {children}
    </span>
  );
}

/**
 * A footer link entry.
 * @property label - Accessible link text.
 * @property href  - Destination URL. Must never be "#".
 * @property external - When true, renders with target="_blank" rel="noopener noreferrer".
 */
interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
}

interface FooterColumn {
  heading: string;
  links: FooterLink[];
}

/**
 * Navigation columns rendered in the footer grid.
 * Internal routes use React Router paths; external links are full URLs.
 * External links must set external:true so the renderer adds the required
 * rel="noopener noreferrer" attribute (prevents reverse-tabnabbing).
 */
const columnLinks: FooterColumn[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Home', href: '/' },
      { label: 'Dashboard', href: '/app' },
      { label: 'Streams', href: '/streams' },
      { label: 'Connect Wallet', href: '/connect-wallet' },
    ],
  },
  {
    heading: 'Contact',
    links: [
      { label: 'Twitter', href: 'https://twitter.com/FluxoraHQ', external: true },
      { label: 'Discord', href: 'https://discord.gg/fluxora', external: true },
      { label: 'GitHub', href: 'https://github.com/Fluxora-Org/Fluxora-Frontend', external: true },
    ],
  },
];

const utilityLinks: FooterLink[] = [];

export default function Footer() {
  const { deployment } = useBackendHealth();
  const { t } = useI18n();
  const deploymentBits = [
    deployment?.version ? t('footer.backendVersion', { version: deployment.version }) : null,
    deployment?.environment ? t('footer.backendEnv', { environment: deployment.environment }) : null,
    deployment?.commit ? t('footer.backendCommit', { commit: deployment.commit.slice(0, 12) }) : null,
  ].filter((v): v is string => Boolean(v));

  return (
    <footer className="footer">
      <div className="footer__container">
        <div className="footer__primary">
          <div className="footer__brand">
            <Link className="footer__logo-link" to="/" aria-label="Fluxora home">
              <span className="footer__logo-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" role="presentation">
                  <path d="M5 7.5c1.5 1 3.2 1.5 5.2 1.5s3.7-.5 5.2-1.5" />
                  <path d="M5 12c1.5 1 3.2 1.5 5.2 1.5s3.7-.5 5.2-1.5" />
                  <path d="M5 16.5c1.5 1 3.2 1.5 5.2 1.5s3.7-.5 5.2-1.5" />
                </svg>
              </span>
              <span className="footer__logo-text">Fluxora</span>
            </Link>

            <p className="footer__tagline">
              Real-time treasury streaming on Stellar. Built for the next generation of DAOs and ecosystem funds.
            </p>

            <div className="footer__socials">
              <a className="footer__icon-button" href="https://twitter.com/FluxoraHQ" target="_blank" rel="noopener noreferrer" aria-label="Twitter (opens in new tab)">
                <svg viewBox="0 0 24 24" role="presentation">
                  <path d="M18.8 7.2a4.1 4.1 0 0 1-1.2.4 2.1 2.1 0 0 0 .9-1.2 4.3 4.3 0 0 1-1.3.5 2.1 2.1 0 0 0-3.6 1.4c0 .2 0 .4.1.6a6.1 6.1 0 0 1-4.4-2.2 2.1 2.1 0 0 0 .7 2.8 2 2 0 0 1-1-.3 2.1 2.1 0 0 0 1.7 2.1l-.5.1h-.4a2.1 2.1 0 0 0 2 1.5 4.2 4.2 0 0 1-2.7.9H8a6 6 0 0 0 3.3 1c4 0 6.2-3.3 6.2-6.1v-.3a4.4 4.4 0 0 0 1.1-1.2Z" />
                </svg>
              </a>
              <a className="footer__icon-button" href="https://discord.gg/fluxora" target="_blank" rel="noopener noreferrer" aria-label="Discord (opens in new tab)">
                <svg viewBox="0 0 24 24" role="presentation">
                  <path d="M8.2 8.5a7 7 0 0 1 1.7-.5l.2.4a9.4 9.4 0 0 1 3.8 0l.2-.4a7 7 0 0 1 1.7.5c1.2 1.8 1.5 3.5 1.4 5.2a7 7 0 0 1-2.2 1.1l-.5-.8a4.5 4.5 0 0 0 .9-.4 5 5 0 0 1-1.4.7 7.5 7.5 0 0 1-4 0 5 5 0 0 1-1.4-.7c.3.2.6.4.9.4l-.5.8a7 7 0 0 1-2.2-1.1c0-1.7.2-3.4 1.4-5.2Zm2.2 4.3c.5 0 .9-.5.9-1s-.4-1-.9-1-.9.5-.9 1 .4 1 .9 1Zm3.2 0c.5 0 .9-.5.9-1s-.4-1-.9-1-.9.5-.9 1 .4 1 .9 1Z" />
                </svg>
              </a>
              <a className="footer__icon-button" href="mailto:hello@fluxora.xyz" aria-label="Email Fluxora">
                <svg viewBox="0 0 24 24" role="presentation">
                  <path d="M4.5 7.5h15a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Zm0 1.4 7.3 4.8 7.2-4.8" />
                </svg>
              </a>
            </div>
          </div>

          {columnLinks.map((column) => (
            <nav className="footer__column" key={column.heading} aria-label={column.heading}>
              <h2 className="footer__column-title">{column.heading}</h2>
              <ul className="footer__column-list">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.external ? (
                      <a
                        className="footer__link"
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {link.label}
                        <VisuallyHidden> (opens in new tab)</VisuallyHidden>
                      </a>
                    ) : (
                      <Link className="footer__link" to={link.href}>
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="footer__secondary">
          <p className="footer__copyright">
            © 2026 Fluxora. Built on Stellar.
            {deploymentBits.length > 0 && (
              <span className="footer__deployment" data-testid="footer-backend-deployment">
                {' '}· {deploymentBits.join(' · ')}
              </span>
            )}
          </p>
          {utilityLinks.length > 0 && (
            <nav className="footer__utility-nav" aria-label="Footer utility links">
              {utilityLinks.map((link) => (
                link.external ? (
                  <a
                    className="footer__utility-link"
                    href={link.href}
                    key={link.label}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link className="footer__utility-link" to={link.href} key={link.label}>
                    {link.label}
                  </Link>
                )
              ))}
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}


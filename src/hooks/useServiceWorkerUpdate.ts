import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '../components/toast/ToastProvider';
import { getPendingServiceWorkerUpdate } from '../lib/registerServiceWorker';

export const SERVICE_WORKER_UPDATE_EVENT = 'fluxora:sw-update-available';

interface ServiceWorkerUpdateDetail {
  reload: () => void;
}

export function useServiceWorkerUpdate(): void {
  const { addToast } = useToast();
  const { t } = useTranslation();
  const lastHandledRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const showUpdateToast = (reload: () => void) => {
      if (lastHandledRef.current === reload) {
        return;
      }
      lastHandledRef.current = reload;

      addToast(t('app.update.available'), 'info', {
        timeout: 0,
        action: {
          label: t('app.update.reload'),
          onClick: reload,
        },
      });
    };

    const pending = getPendingServiceWorkerUpdate();
    if (pending) {
      showUpdateToast(pending.reload);
    }

    const handleUpdateAvailable = (event: Event) => {
      const detail = (event as CustomEvent<ServiceWorkerUpdateDetail>).detail;
      if (detail && typeof detail.reload === 'function') {
        showUpdateToast(detail.reload);
      }
    };

    window.addEventListener(SERVICE_WORKER_UPDATE_EVENT, handleUpdateAvailable);

    return () => {
      window.removeEventListener(SERVICE_WORKER_UPDATE_EVENT, handleUpdateAvailable);
    };
  }, [addToast, t]);
}

export default useServiceWorkerUpdate;
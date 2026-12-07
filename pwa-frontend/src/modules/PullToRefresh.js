// --- Pull-to-Refresh (iOS & Mobile PWA) ---
// Performs a fast in-app cloud refresh without full-page white flash when onRefresh is provided.

export function initPullToRefresh({ onRefresh } = {}) {
    let pStart = { y: 0 };
    let pCurrent = { y: 0 };
    const ptrContainer = document.getElementById('ptr-indicator');
    const ptrIcon = document.getElementById('ptr-icon');
    const ptrText = document.getElementById('ptr-text');
    const MAX_PULL = 150;
    const TRIGGER_PULL = 80;
    let isPulling = false;
    let isRefreshing = false;

    if (!ptrContainer || !ptrIcon || !ptrText) return;

    function resetIndicator() {
        ptrContainer.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s ease';
        ptrContainer.style.transform = 'translateY(-150px)';
        ptrContainer.classList.add('opacity-0');
        setTimeout(() => {
            ptrIcon.classList.remove('animate-spin');
            ptrIcon.textContent = 'arrow_downward';
            ptrContainer.classList.add('-translate-y-full');
        }, 350);
    }

    document.addEventListener('touchstart', (e) => {
        if (isRefreshing) return;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

        if (scrollTop <= 5) {
            pStart.y = e.touches[0].clientY;
            pCurrent.y = pStart.y;
            isPulling = true;
            ptrContainer.style.transition = 'none';
        }
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!isPulling || isRefreshing) return;
        pCurrent.y = e.touches[0].clientY;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

        const pullDistance = pCurrent.y - pStart.y;

        if (pullDistance > 0 && scrollTop <= 5) {
            if (e.cancelable) {
                e.preventDefault();
            }

            let visualPull = pullDistance * 0.45;
            if (visualPull > MAX_PULL) visualPull = MAX_PULL + (visualPull - MAX_PULL) * 0.1;

            ptrContainer.style.transform = `translateY(${visualPull}px)`;
            ptrContainer.classList.remove('opacity-0', '-translate-y-full');

            if (visualPull >= TRIGGER_PULL) {
                ptrIcon.textContent = 'autorenew';
                ptrIcon.classList.add('animate-spin');
                ptrText.textContent = 'Solte para atualizar';
            } else {
                ptrIcon.textContent = 'arrow_downward';
                ptrIcon.classList.remove('animate-spin');
                ptrText.textContent = 'Puxe para atualizar';
            }
        }
    }, { passive: false });

    document.addEventListener('touchend', async () => {
        if (!isPulling || isRefreshing) return;
        isPulling = false;

        const pullDistance = pCurrent.y - pStart.y;
        const visualPull = pullDistance * 0.45;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

        ptrContainer.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s ease';

        if (visualPull >= TRIGGER_PULL && scrollTop <= 5) {
            ptrContainer.style.transform = `translateY(${TRIGGER_PULL - 20}px)`;
            ptrIcon.textContent = 'autorenew';
            ptrIcon.classList.add('animate-spin');
            ptrText.textContent = 'Atualizando...';

            if (typeof onRefresh === 'function') {
                isRefreshing = true;
                try {
                    await onRefresh();
                } finally {
                    isRefreshing = false;
                    resetIndicator();
                }
            } else {
                setTimeout(() => {
                    window.location.reload();
                }, 350);
            }
        } else {
            resetIndicator();
        }
    });
}

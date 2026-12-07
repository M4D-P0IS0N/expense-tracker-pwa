// --- Neural Border Canvas Animation ---
// Renders an animated neural-network-style border using HTML5 Canvas.
// Automatically pauses in Schematic theme, hidden tabs, or prefers-reduced-motion to save CPU/GPU.

export function initNeuralBorder() {
    const canvas = document.getElementById('neural-border-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.clearRect !== 'function') return;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let isRunning = false;

    const reducedMotionQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    function resize() {
        if (!canvas.parentElement) return;
        width = canvas.parentElement.offsetWidth;
        height = canvas.parentElement.offsetHeight;
        canvas.width = width;
        canvas.height = height;
    }

    // Nodes around the perimeter
    const colors = ['#00ff80', '#00f2ff', '#b300ff'];
    const nodes = [];
    for (let i = 0; i < 8; i++) {
        nodes.push({
            progress: i / 8 + (Math.random() * 0.05),
            speed: 0.001 + Math.random() * 0.0015,
            color: colors[i % colors.length]
        });
    }

    const sparkles = [];
    let time = 0;

    function getPoint(p) {
        p = p % 1;
        if (p < 0) p += 1;
        const total = width * 2 + height * 2;
        if (total <= 0) return { x: 0, y: 0, nx: 0, ny: 0 };
        let d = p * total;
        if (d < width) return { x: d, y: 0, nx: 0, ny: 1 };
        d -= width;
        if (d < height) return { x: width, y: d, nx: -1, ny: 0 };
        d -= height;
        if (d < width) return { x: width - d, y: height, nx: 0, ny: -1 };
        d -= width;
        return { x: 0, y: height - d, nx: 1, ny: 0 };
    }

    function draw() {
        if (width <= 0 || height <= 0) return;
        ctx.clearRect(0, 0, width, height);
        time += 0.006;

        nodes.forEach((n) => { n.progress += n.speed * 0.15; });
        nodes.sort((a, b) => (a.progress % 1) - (b.progress % 1));

        if (sparkles.length < 18 && Math.random() < 0.15) {
            sparkles.push({
                progress: Math.random(),
                life: 1.0,
                decay: 0.015 + Math.random() * 0.02,
                color: colors[Math.floor(Math.random() * colors.length)],
                offset: (Math.random() - 0.5) * 4
            });
        }

        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const perimeter = width * 2 + height * 2;
        const inset = 3;

        // Batch each node-to-node wave into a single polyline stroke instead of ~20 blurred sub-strokes
        for (let i = 0; i < nodes.length; i++) {
            const n1 = nodes[i];
            const n2 = nodes[(i + 1) % nodes.length];

            let d1 = n1.progress % 1;
            let d2 = n2.progress % 1;
            if (d2 < d1) d2 += 1;

            const dist1D = (d2 - d1) * perimeter;
            const steps = Math.max(1, Math.min(28, Math.floor(dist1D / 8)));

            ctx.beginPath();
            for (let j = 0; j <= steps; j++) {
                const prog = j / steps;
                const curr1D = d1 + (d2 - d1) * prog;
                const pt = getPoint(curr1D);

                const amp = 3.5 * Math.sin(prog * Math.PI);
                const waveOffset = amp * Math.sin((j * 0.6) - time * 2);

                const finalX = pt.x + pt.nx * (waveOffset + inset);
                const finalY = pt.y + pt.ny * (waveOffset + inset);

                if (j === 0) ctx.moveTo(finalX, finalY);
                else ctx.lineTo(finalX, finalY);
            }

            ctx.strokeStyle = n1.color;
            ctx.shadowColor = n1.color;
            ctx.shadowBlur = 6;
            ctx.stroke();
        }
        ctx.shadowBlur = 0;

        for (let i = sparkles.length - 1; i >= 0; i--) {
            const s = sparkles[i];
            s.life -= s.decay;
            if (s.life <= 0) {
                sparkles.splice(i, 1);
                continue;
            }

            const pt = getPoint(s.progress);
            const sX = pt.x + pt.nx * (inset + s.offset);
            const sY = pt.y + pt.ny * (inset + s.offset);

            ctx.beginPath();
            ctx.arc(sX, sY, 1.2, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = Math.max(0, s.life);
            ctx.fill();
        }
        ctx.globalAlpha = 1.0;
    }

    let lastFrameTime = 0;
    function loop(timestamp) {
        if (!isRunning) return;
        rafId = requestAnimationFrame(loop);
        if (timestamp - lastFrameTime < 33) return;
        lastFrameTime = timestamp;
        draw();
    }

    function shouldAnimate() {
        if (document.hidden) return false;
        if (document.documentElement.getAttribute('data-theme') === 'schematic') return false;
        if (reducedMotionQuery && reducedMotionQuery.matches) return false;
        return true;
    }

    function syncAnimationState() {
        if (shouldAnimate()) {
            if (!isRunning) {
                resize();
                isRunning = true;
                rafId = requestAnimationFrame(loop);
            }
        } else {
            if (isRunning) {
                isRunning = false;
                if (rafId && typeof cancelAnimationFrame === 'function') {
                    cancelAnimationFrame(rafId);
                }
            }
            if (width > 0 && height > 0) {
                ctx.clearRect(0, 0, width, height);
            }
        }
    }

    window.addEventListener('resize', resize);
    window.addEventListener('app:themechange', syncAnimationState);
    document.addEventListener('visibilitychange', syncAnimationState);
    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
        reducedMotionQuery.addEventListener('change', syncAnimationState);
    }

    resize();
    syncAnimationState();
}

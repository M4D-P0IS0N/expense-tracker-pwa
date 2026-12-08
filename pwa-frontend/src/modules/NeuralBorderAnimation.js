// --- Total Balance Card Canvas Animation ---
// Renders a neural-network border in the default Cyberpunk Glass theme,
// and an animated technical drafting sketch (lines, dimensions, compass arcs,
// hatch marks and construction guides being drawn and erased) in the
// Technical Schematic theme.
// Automatically pauses on hidden tabs or prefers-reduced-motion to save CPU/GPU.

function clamp01(value) {
    if (value <= 0) return 0;
    if (value >= 1) return 1;
    return value;
}

function easeInOutCubic(t) {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function snapPixel(v) {
    return Math.round(v) + 0.5;
}

function drawPartialSegment(ctx, x1, y1, x2, y2, startT, endT) {
    const s = clamp01(startT);
    const e = clamp01(endT);
    if (e <= s) return null;
    const sx = x1 + (x2 - x1) * s;
    const sy = y1 + (y2 - y1) * s;
    const ex = x1 + (x2 - x1) * e;
    const ey = y1 + (y2 - y1) * e;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    return { sx, sy, ex, ey };
}

function setDash(ctx, pattern) {
    if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash(pattern);
    }
}

function drawPenReticle(ctx, x, y, alpha, isErasing = false) {
    ctx.save();
    setDash(ctx, []);
    ctx.strokeStyle = isErasing ? `rgba(17, 17, 17, ${alpha * 0.55})` : `rgba(17, 17, 17, ${alpha})`;
    ctx.fillStyle = `rgba(17, 17, 17, ${alpha})`;
    ctx.lineWidth = 0.8;

    if (isErasing) {
        // Subtle drafting eraser rectangle passing along the erasing edge
        ctx.strokeRect(x - 3.5, y - 2.5, 7, 5);
    } else {
        // Fine technical pen nib crosshair + center dot
        ctx.beginPath();
        ctx.moveTo(x - 4, y);
        ctx.lineTo(x + 4, y);
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x, y + 4);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

export function initNeuralBorder() {
    const canvas = document.getElementById('neural-border-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.clearRect !== 'function') return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isRunning = false;

    const reducedMotionQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    function getActiveTheme() {
        return document.documentElement.getAttribute('data-theme') === 'schematic'
            ? 'schematic'
            : 'default';
    }

    function resize() {
        if (!canvas.parentElement) return;
        width = canvas.parentElement.offsetWidth;
        height = canvas.parentElement.offsetHeight;
        dpr = Math.min(typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : 1, 2);
        canvas.width = Math.max(0, Math.round(width * dpr));
        canvas.height = Math.max(0, Math.round(height * dpr));
        if (typeof ctx.setTransform === 'function') {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
    }

    // =========================================================================
    // MODE 1: CYBERPUNK GLASS — NEURAL BORDER
    // =========================================================================
    const colors = ['#00ff80', '#00f2ff', '#b300ff'];
    const nodes = [];
    for (let i = 0; i < 8; i++) {
        nodes.push({
            progress: i / 8 + (Math.random() * 0.05),
            speed: 0.001 + Math.random() * 0.0015,
            color: colors[i % colors.length],
        });
    }

    const sparkles = [];
    let neuralTime = 0;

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

    function drawNeuralFrame() {
        if (width <= 0 || height <= 0) return;
        ctx.clearRect(0, 0, width, height);
        neuralTime += 0.006;

        nodes.forEach((n) => { n.progress += n.speed * 0.15; });
        nodes.sort((a, b) => (a.progress % 1) - (b.progress % 1));

        if (sparkles.length < 18 && Math.random() < 0.15) {
            sparkles.push({
                progress: Math.random(),
                life: 1.0,
                decay: 0.015 + Math.random() * 0.02,
                color: colors[Math.floor(Math.random() * colors.length)],
                offset: (Math.random() - 0.5) * 4,
            });
        }

        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([]);

        const perimeter = width * 2 + height * 2;
        const inset = 3;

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
                const waveOffset = amp * Math.sin((j * 0.6) - neuralTime * 2);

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

    // =========================================================================
    // MODE 2: TECHNICAL SCHEMATIC — DRAFTING SKETCH (WRITE & ERASE)
    // =========================================================================
    const SKETCH_TYPES = ['dimension', 'compass', 'polyline', 'hatch', 'crosshair'];
    const DIMENSION_LABELS = ['Δ 1:10', 'SEC-A', '48.0', 'L-02', 'REF.01', 'Ø 24'];
    const COMPASS_LABELS = ['R18', '45°', 'R22', '60°', 'R14'];

    let schematicTime = 0;
    let sketches = [];
    let sketchCounter = 0;

    function createSketchForSlot(slotIndex, totalSlots, initialPhaseOffset = 0) {
        const w = Math.max(width, 280);
        const h = Math.max(height, 96);

        // Keep most technical sketches in the open right/lower area so "Saldo Total" text stays crystal clear
        const isCompact = w < 420;
        const safeLeft = isCompact ? w * 0.44 : w * 0.36;
        const safeRight = w - 20;
        const usableW = Math.max(90, safeRight - safeLeft);
        const bandW = usableW / totalSlots;

        const minX = safeLeft + slotIndex * bandW + 8;
        const maxX = Math.max(minX + 36, safeLeft + (slotIndex + 1) * bandW - 8);
        const cx = minX + Math.random() * (maxX - minX);

        // Avoid the Sync pill at top-right corner
        const isRightMost = slotIndex === totalSlots - 1;
        const minY = isRightMost ? Math.max(46, h * 0.44) : 22;
        const maxY = Math.max(minY + 18, h - 20);
        const cy = minY + Math.random() * (maxY - minY);

        const type = SKETCH_TYPES[(sketchCounter++) % SKETCH_TYPES.length];
        const drawDur = 1.6 + Math.random() * 0.9;
        const holdDur = 1.2 + Math.random() * 1.1;
        const eraseDur = 1.1 + Math.random() * 0.7;
        const pauseDur = 0.45 + Math.random() * 0.55;
        const totalDur = drawDur + holdDur + eraseDur + pauseDur;

        const base = {
            slotIndex,
            type,
            cx,
            cy,
            age: initialPhaseOffset * totalDur,
            drawDur,
            holdDur,
            eraseDur,
            pauseDur,
            totalDur,
            label: '',
        };

        if (type === 'dimension') {
            const len = Math.min(bandW * 0.85, 68 + Math.random() * 44);
            base.x1 = Math.max(safeLeft, cx - len / 2);
            base.x2 = Math.min(safeRight, base.x1 + len);
            base.y = snapPixel(cy);
            base.extH = 7 + Math.random() * 5;
            base.label = DIMENSION_LABELS[sketchCounter % DIMENSION_LABELS.length];
        } else if (type === 'compass') {
            base.radius = Math.min(24, Math.max(13, h * 0.17 + Math.random() * 6));
            base.startAngle = -Math.PI * 0.85 + Math.random() * Math.PI * 0.6;
            base.sweep = Math.PI * (0.65 + Math.random() * 0.65);
            base.label = COMPASS_LABELS[sketchCounter % COMPASS_LABELS.length];
        } else if (type === 'polyline') {
            const span = Math.min(bandW * 0.9, 76 + Math.random() * 40);
            const x0 = Math.max(safeLeft, cx - span / 2);
            const steps = 4;
            const pts = [];
            for (let i = 0; i <= steps; i++) {
                const px = x0 + (span * i) / steps;
                const py = Math.max(minY, Math.min(maxY, cy + (Math.random() - 0.5) * 26));
                pts.push({ x: px, y: py });
            }
            base.points = pts;
            base.baseY = snapPixel(Math.min(h - 14, maxY + 4));
        } else if (type === 'hatch') {
            base.boxW = Math.min(bandW * 0.72, 46 + Math.random() * 28);
            base.boxH = 16 + Math.random() * 12;
            base.x = Math.max(safeLeft, Math.min(safeRight - base.boxW, cx - base.boxW / 2));
            base.y = Math.max(minY, Math.min(maxY - base.boxH, cy - base.boxH / 2));
            base.linesCount = Math.max(5, Math.floor((base.boxW + base.boxH) / 8));
        } else {
            base.armX = 24 + Math.random() * 18;
            base.armY = 14 + Math.random() * 10;
            base.ringR = 5 + Math.random() * 3.5;
        }

        return base;
    }

    function ensureSchematicSketches() {
        const desiredCount = width < 420 ? 2 : 3;
        if (sketches.length !== desiredCount) {
            sketches = [];
            for (let i = 0; i < desiredCount; i++) {
                sketches.push(createSketchForSlot(i, desiredCount, i / desiredCount));
            }
        }
    }

    function drawStaticSchematicGuides() {
        if (width <= 0 || height <= 0) return;

        ctx.save();
        ctx.strokeStyle = 'rgba(17, 17, 17, 0.11)';
        ctx.lineWidth = 1;
        ctx.setLineDash([]);

        // Subtle drafting ruler ticks along bottom inner edge
        const tickSpacing = 12;
        const baseY = height - 4;
        ctx.beginPath();
        for (let x = 16; x < width - 16; x += tickSpacing) {
            const isMajor = ((x - 16) / tickSpacing) % 4 === 0;
            const tickLen = isMajor ? 5 : 2.5;
            const sx = snapPixel(x);
            ctx.moveTo(sx, baseY);
            ctx.lineTo(sx, baseY - tickLen);
        }
        ctx.stroke();

        // Subtle drafting baseline on top-right / bottom-left framing
        ctx.strokeStyle = 'rgba(17, 17, 17, 0.08)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(16, snapPixel(height - 9));
        ctx.lineTo(width - 16, snapPixel(height - 9));
        ctx.stroke();

        ctx.restore();
    }

    function drawAnimatedBorderDraftLine(t) {
        // A quiet drafting pencil line that traces and erases along the top & bottom perimeter margins
        const margin = 5.5;
        const span = Math.max(40, width - 36);
        const cycle = (t * 0.11) % 1;

        let head = 0;
        let tail = 0;
        if (cycle < 0.45) {
            head = easeInOutCubic(cycle / 0.45);
            tail = 0;
        } else if (cycle < 0.62) {
            head = 1;
            tail = 0;
        } else if (cycle < 0.94) {
            head = 1;
            tail = easeInOutCubic((cycle - 0.62) / 0.32);
        } else {
            return;
        }

        const xStart = 18 + span * tail;
        const xEnd = 18 + span * head;
        if (xEnd <= xStart + 1) return;

        ctx.save();
        ctx.strokeStyle = 'rgba(17, 17, 17, 0.18)';
        ctx.lineWidth = 0.9;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(xStart, snapPixel(margin));
        ctx.lineTo(xEnd, snapPixel(margin));
        ctx.stroke();

        // Tiny nib indicator while actively drawing or erasing the perimeter draft line
        if (cycle < 0.45) {
            drawPenReticle(ctx, xEnd, snapPixel(margin), 0.34, false);
        } else if (cycle >= 0.62 && cycle < 0.94) {
            drawPenReticle(ctx, xStart, snapPixel(margin), 0.28, true);
        }
        ctx.restore();
    }

    function drawSketch(sketch) {
        const { age, drawDur, holdDur, eraseDur } = sketch;
        let startT = 0;
        let endT = 0;
        let isDrawing = false;
        let isErasing = false;
        let labelAlpha = 0;

        if (age < drawDur) {
            endT = easeInOutCubic(age / drawDur);
            isDrawing = true;
            labelAlpha = clamp01((endT - 0.45) / 0.45);
        } else if (age < drawDur + holdDur) {
            endT = 1;
            labelAlpha = 1;
        } else if (age < drawDur + holdDur + eraseDur) {
            startT = easeInOutCubic((age - drawDur - holdDur) / eraseDur);
            endT = 1;
            isErasing = true;
            labelAlpha = clamp01(1 - startT * 1.4);
        } else {
            return;
        }

        ctx.save();
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';

        const inkAlpha = isErasing ? 0.16 * (1 - startT * 0.4) : 0.2;
        const faintAlpha = inkAlpha * 0.55;

        if (sketch.type === 'dimension') {
            const { x1, x2, y, extH, label } = sketch;

            // Extension ticks (dashed construction lines)
            ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha})`;
            ctx.lineWidth = 0.85;
            ctx.setLineDash([2, 2.5]);
            if (endT > 0.05 && startT < 0.25) {
                drawPartialSegment(ctx, snapPixel(x1), y - extH, snapPixel(x1), y + extH, 0, Math.min(1, endT * 3));
            }
            if (endT > 0.78 && startT < 0.95) {
                drawPartialSegment(ctx, snapPixel(x2), y - extH, snapPixel(x2), y + extH, 0, clamp01((endT - 0.78) * 4.5));
            }

            // Main dimension line
            ctx.setLineDash([]);
            ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha})`;
            ctx.lineWidth = 1;
            const seg = drawPartialSegment(ctx, x1, y, x2, y, startT, endT);

            // Architectural 45° end ticks
            if (endT > 0.12 && startT < 0.15) {
                ctx.beginPath();
                ctx.moveTo(x1 - 3, y + 3);
                ctx.lineTo(x1 + 3, y - 3);
                ctx.stroke();
            }
            if (endT > 0.92 && startT < 0.92) {
                ctx.beginPath();
                ctx.moveTo(x2 - 3, y + 3);
                ctx.lineTo(x2 + 3, y - 3);
                ctx.stroke();
            }

            // Technical annotation text
            if (labelAlpha > 0.02 && typeof ctx.fillText === 'function') {
                ctx.font = '600 8px "JetBrains Mono", monospace';
                ctx.fillStyle = `rgba(17, 17, 17, ${0.24 * labelAlpha})`;
                ctx.textAlign = 'center';
                ctx.fillText(label, (x1 + x2) / 2, y - 5);
            }

            if (seg && isDrawing) drawPenReticle(ctx, seg.ex, seg.ey, 0.36, false);
            else if (seg && isErasing) drawPenReticle(ctx, seg.sx, seg.sy, 0.28, true);
        } else if (sketch.type === 'compass') {
            const { cx, cy, radius, startAngle, sweep, label } = sketch;
            const a1 = startAngle + sweep * startT;
            const a2 = startAngle + sweep * endT;

            // Center crosshair (+)
            const centerAlpha = faintAlpha * (isErasing ? 1 - startT : Math.min(1, endT * 4));
            ctx.strokeStyle = `rgba(17, 17, 17, ${centerAlpha})`;
            ctx.lineWidth = 0.85;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(cx - 4, snapPixel(cy));
            ctx.lineTo(cx + 4, snapPixel(cy));
            ctx.moveTo(snapPixel(cx), cy - 4);
            ctx.lineTo(snapPixel(cx), cy + 4);
            ctx.stroke();

            // Active radius guide line while tracing or holding
            if (isDrawing || !isErasing) {
                ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha})`;
                setDash(ctx, [2.5, 2.5]);
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx + Math.cos(a2) * radius, cy + Math.sin(a2) * radius);
                ctx.stroke();
            }

            // Compass arc
            if (a2 > a1 + 0.01) {
                ctx.setLineDash([]);
                ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha})`;
                ctx.lineWidth = 1.05;
                ctx.beginPath();
                ctx.arc(cx, cy, radius, a1, a2);
                ctx.stroke();

                const activeAngle = isDrawing ? a2 : a1;
                const tipX = cx + Math.cos(activeAngle) * radius;
                const tipY = cy + Math.sin(activeAngle) * radius;
                if (isDrawing) drawPenReticle(ctx, tipX, tipY, 0.38, false);
                else if (isErasing) drawPenReticle(ctx, tipX, tipY, 0.28, true);
            }

            if (labelAlpha > 0.02 && typeof ctx.fillText === 'function') {
                ctx.font = '600 8px "JetBrains Mono", monospace';
                ctx.fillStyle = `rgba(17, 17, 17, ${0.22 * labelAlpha})`;
                ctx.textAlign = 'left';
                ctx.fillText(label, cx + radius + 4, cy + 3);
            }
        } else if (sketch.type === 'polyline') {
            const { points, baseY } = sketch;
            const segCount = points.length - 1;
            const startPos = startT * segCount;
            const endPos = endT * segCount;

            // Faint baseline
            ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha * 0.7})`;
            ctx.lineWidth = 0.8;
            ctx.setLineDash([2, 3]);
            drawPartialSegment(ctx, points[0].x, baseY, points[points.length - 1].x, baseY, startT, endT);

            // Polyline segments
            ctx.setLineDash([]);
            ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha})`;
            ctx.lineWidth = 1.05;
            let activePt = null;

            for (let i = 0; i < segCount; i++) {
                const segStart = clamp01(startPos - i);
                const segEnd = clamp01(endPos - i);
                if (segEnd <= segStart) continue;
                const pA = points[i];
                const pB = points[i + 1];
                const seg = drawPartialSegment(ctx, pA.x, pA.y, pB.x, pB.y, segStart, segEnd);
                if (seg) {
                    if (isDrawing) activePt = { x: seg.ex, y: seg.ey };
                    else if (isErasing && !activePt) activePt = { x: seg.sx, y: seg.sy };
                }
            }

            // Square node markers + vertical projection drops on visible vertices
            for (let i = 0; i < points.length; i++) {
                if (i >= startPos && i <= endPos) {
                    const pt = points[i];
                    ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha * 0.75})`;
                    ctx.setLineDash([1.5, 2.5]);
                    ctx.beginPath();
                    ctx.moveTo(snapPixel(pt.x), pt.y + 3);
                    ctx.lineTo(snapPixel(pt.x), baseY);
                    ctx.stroke();

                    ctx.setLineDash([]);
                    ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha * 1.1})`;
                    ctx.fillStyle = '#f5f6f8';
                    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
                    ctx.strokeRect(pt.x - 2, pt.y - 2, 4, 4);
                }
            }

            if (activePt && isDrawing) drawPenReticle(ctx, activePt.x, activePt.y, 0.36, false);
            else if (activePt && isErasing) drawPenReticle(ctx, activePt.x, activePt.y, 0.28, true);
        } else if (sketch.type === 'hatch') {
            const { x, y, boxW, boxH, linesCount } = sketch;

            // Dashed bounding frame
            ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha})`;
            ctx.lineWidth = 0.8;
            ctx.setLineDash([3, 2.5]);
            if (endT > startT) {
                ctx.globalAlpha = clamp01((endT - startT) * 1.3);
                ctx.strokeRect(snapPixel(x), snapPixel(y), Math.round(boxW), Math.round(boxH));
                ctx.globalAlpha = 1;
            }

            // Diagonal hatch lines drawn and erased sequentially
            ctx.setLineDash([]);
            ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha})`;
            ctx.lineWidth = 0.9;
            const step = (boxW + boxH) / linesCount;
            let activePt = null;

            for (let i = 1; i < linesCount; i++) {
                const lineStart = clamp01(startT * linesCount - (i - 1));
                const lineEnd = clamp01(endT * linesCount - (i - 1));
                if (lineEnd <= lineStart) continue;

                const offset = i * step;
                const lx1 = x + Math.max(0, offset - boxH);
                const ly1 = y + Math.min(boxH, offset);
                const lx2 = x + Math.min(boxW, offset);
                const ly2 = y + Math.max(0, offset - boxW);
                const seg = drawPartialSegment(ctx, lx1, ly1, lx2, ly2, lineStart, lineEnd);
                if (seg) {
                    if (isDrawing) activePt = { x: seg.ex, y: seg.ey };
                    else if (isErasing && !activePt) activePt = { x: seg.sx, y: seg.sy };
                }
            }

            if (activePt && isDrawing) drawPenReticle(ctx, activePt.x, activePt.y, 0.34, false);
            else if (activePt && isErasing) drawPenReticle(ctx, activePt.x, activePt.y, 0.26, true);
        } else {
            // Crosshair construction axes + precision target circle
            const { cx, cy, armX, armY, ringR } = sketch;
            ctx.strokeStyle = `rgba(17, 17, 17, ${faintAlpha})`;
            ctx.lineWidth = 0.85;
            ctx.setLineDash([3, 2.5]);

            const hSeg = drawPartialSegment(ctx, cx - armX, snapPixel(cy), cx + armX, snapPixel(cy), startT, endT);
            drawPartialSegment(ctx, snapPixel(cx), cy - armY, snapPixel(cx), cy + armY, startT, endT);

            if (endT > startT) {
                ctx.setLineDash([]);
                ctx.strokeStyle = `rgba(17, 17, 17, ${inkAlpha})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(cx, cy, ringR, -Math.PI / 2 + Math.PI * 2 * startT, -Math.PI / 2 + Math.PI * 2 * endT);
                ctx.stroke();
            }

            if (hSeg && isDrawing) drawPenReticle(ctx, hSeg.ex, hSeg.ey, 0.34, false);
            else if (hSeg && isErasing) drawPenReticle(ctx, hSeg.sx, hSeg.sy, 0.26, true);
        }

        ctx.restore();
    }

    function drawSchematicFrame(dtSeconds) {
        if (width <= 0 || height <= 0) return;
        ctx.clearRect(0, 0, width, height);
        schematicTime += dtSeconds;

        drawStaticSchematicGuides();
        drawAnimatedBorderDraftLine(schematicTime);

        ensureSchematicSketches();
        const totalSlots = sketches.length;
        for (let i = 0; i < totalSlots; i++) {
            const sketch = sketches[i];
            sketch.age += dtSeconds;
            if (sketch.age >= sketch.totalDur) {
                sketches[i] = createSketchForSlot(i, totalSlots, 0);
            }
            drawSketch(sketches[i]);
        }
    }

    // =========================================================================
    // LOOP & LIFECYCLE MANAGEMENT
    // =========================================================================
    let lastFrameTime = 0;

    function loop(timestamp) {
        if (!isRunning) return;
        rafId = requestAnimationFrame(loop);
        if (lastFrameTime && timestamp - lastFrameTime < 33) return;
        const dtMs = lastFrameTime ? Math.min(80, timestamp - lastFrameTime) : 33;
        lastFrameTime = timestamp;

        if (getActiveTheme() === 'schematic') {
            drawSchematicFrame(dtMs / 1000);
        } else {
            drawNeuralFrame();
        }
    }

    function shouldAnimate() {
        if (document.hidden) return false;
        if (reducedMotionQuery && reducedMotionQuery.matches) return false;
        return true;
    }

    function syncAnimationState() {
        if (shouldAnimate()) {
            resize();
            // Reset schematic sketch coordinates if switching into schematic mode
            if (getActiveTheme() === 'schematic') {
                sketches = [];
            }
            if (!isRunning) {
                lastFrameTime = 0;
                isRunning = true;
                rafId = requestAnimationFrame(loop);
            } else if (width > 0 && height > 0) {
                ctx.clearRect(0, 0, width, height);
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
                // In reduced-motion mode, keep a calm static drafting ruler on the Schematic theme
                if (!document.hidden && getActiveTheme() === 'schematic') {
                    drawStaticSchematicGuides();
                }
            }
        }
    }

    function handleResize() {
        resize();
        sketches = [];
        if (!isRunning && !document.hidden && getActiveTheme() === 'schematic' && width > 0 && height > 0) {
            ctx.clearRect(0, 0, width, height);
            drawStaticSchematicGuides();
        }
    }

    window.addEventListener('resize', handleResize);
    if (typeof ResizeObserver === 'function' && canvas.parentElement) {
        const ro = new ResizeObserver(handleResize);
        ro.observe(canvas.parentElement);
    }
    window.addEventListener('app:themechange', syncAnimationState);
    document.addEventListener('visibilitychange', syncAnimationState);
    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
        reducedMotionQuery.addEventListener('change', syncAnimationState);
    }

    resize();
    syncAnimationState();
}

class MultiRingBuffer {
  constructor(capacity, numSeries) {
    this.capacity = capacity;
    this.numSeries = numSeries;
    this.times = new Float64Array(capacity);
    this.series = Array.from({ length: numSeries }, () => new Float32Array(capacity));
    this.head = 0;
    this.size = 0;
    this.totalWritten = 0;
  }

  pushNow(valuesArray) {
    this.push(Date.now(), valuesArray);
  }

  push(time, valuesArray) {
    this.times[this.head] = time;
    for (let s = 0; s < this.numSeries; s++) {
      this.series[s][this.head] = valuesArray[s];
    }
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) this.size++;
    this.totalWritten++;
  }

  getValue(seriesIdx, absIndex) {
    return this.series[seriesIdx][absIndex % this.capacity];
  }

  getTime(absIndex) {
    return this.times[absIndex % this.capacity];
  }

  get oldestIndex() {
    return this.totalWritten - this.size;
  }

  get newestIndex() {
    return this.totalWritten - 1;
  }
}

class MultiRealtimeGraph {
  constructor(canvas, buffer, seriesConfig, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.buffer = buffer;
    this.seriesConfig = seriesConfig.map(cfg => ({
      axis: 'left',
      unit: '',
      ...cfg,
      visible: true
    }));

    this.autoScaleY = options.autoScaleY ?? true;
    this.yPadRatio = options.yPadRatio ?? 0.1;

    this.yMin = options.yMin ?? 0;
    this.yMax = options.yMax ?? 1000;
    this.yLabel = options.yLabel ?? '';

    this.y2Min = options.y2Min ?? 0;
    this.y2Max = options.y2Max ?? 1000;
    this.y2Label = options.y2Label ?? '';

    this.xLabel = options.xLabel ?? '';

    this.setLines = (options.setLines ?? []).map(line => ({
      axis: 'left',
      color: '#f85149',
      dash: [6, 4],
      width: 1.2,
      label: '',
      value: 0,
      ...line
    }));

    this.windowSize = options.windowSize ?? 600;
    this.minWindow = 20;
    this.maxWindow = buffer.capacity;

    this.isFollowing = true;
    this.viewEndIdx = 0;
    this.hoverX = null;

    this.padding = { top: 20, right: 72, bottom: 48, left: 72 };
    this.width = 0;
    this.height = 0;

    this.setupResize();
    this.setupInteractions();
  }

  setupResize() {
    const resize = () => {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return; 
      const dpr = window.devicePixelRatio || 1;
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = rect.width * dpr;
      this.canvas.height = rect.height * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(this.canvas.parentElement);
    resize();
  }

  setupInteractions() {
    let isDragging = false;
    let lastX = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      isDragging = true;
      lastX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.hoverX = e.clientX - rect.left;

      if (!isDragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;

      const plotWidth = this.width - this.padding.left - this.padding.right;
      const deltaPoints = Math.round(-dx * (this.windowSize / plotWidth));
      if (deltaPoints !== 0) this.pan(deltaPoints);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      isDragging = false;
      this.canvas.releasePointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverX = null;
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.shiftKey) {
        const zoomFactor = e.deltaY > 0 ? 1.15 : 0.85;
        this.windowSize = Math.round(
          Math.min(this.maxWindow, Math.max(this.minWindow, this.windowSize * zoomFactor))
        );
      } else {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const step = Math.max(1, Math.round(this.windowSize * 0.08)) * Math.sign(delta);
        this.pan(step);
      }
    }, { passive: false });
  }

  pan(deltaPoints) {
    if (this.buffer.size === 0) return;
    this.isFollowing = false;

    const minEnd = Math.min(this.buffer.newestIndex, this.buffer.oldestIndex + this.windowSize - 1);
    const maxEnd = this.buffer.newestIndex;

    this.viewEndIdx = Math.min(maxEnd, Math.max(minEnd, this.viewEndIdx + deltaPoints));
    if (this.viewEndIdx >= maxEnd) this.enableFollow();
    this.onStateChange?.();
  }

  enableFollow() {
    this.isFollowing = true;
    this.viewEndIdx = this.buffer.newestIndex;
    this.onStateChange?.();
  }

  computeAxisBounds(axisSide, startIdx, endIdx, hardMin, hardMax) {
    if (!this.autoScaleY) return [hardMin, hardMax];

    let minVal = Infinity;
    let maxVal = -Infinity;

    for (let s = 0; s < this.seriesConfig.length; s++) {
      const cfg = this.seriesConfig[s];
      if (!cfg.visible || cfg.axis !== axisSide) continue;

      for (let idx = startIdx; idx <= endIdx; idx++) {
        const v = this.buffer.getValue(s, idx);
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }

    if (minVal === Infinity || maxVal === -Infinity) {
      return [hardMin, hardMax];
    }

    if (maxVal === minVal) {
      const pad = Math.abs(maxVal) * 0.1 || 1;
      return [
        Math.max(hardMin, minVal - pad),
        Math.min(hardMax, maxVal + pad)
      ];
    }

    const span = maxVal - minVal;
    const pad = span * this.yPadRatio;
    return [
      Math.max(hardMin, minVal - pad),
      Math.min(hardMax, maxVal + pad)
    ];
  }

  formatTick(val, span) {
    if (span < 1) return val.toFixed(2);
    if (span < 10) return val.toFixed(1);
    return val.toFixed(0);
  }

  render() {
    const ctx = this.ctx;
    const { width, height, padding } = this;
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;

    ctx.fillStyle = '#161b22';
    ctx.fillRect(0, 0, width, height);

    if (this.buffer.size < 2) return;

    if (this.isFollowing) {
      this.viewEndIdx = this.buffer.newestIndex;
    } else {
      const minAllowed = Math.min(this.buffer.newestIndex, this.buffer.oldestIndex + this.windowSize - 1);
      if (this.viewEndIdx < minAllowed) this.viewEndIdx = minAllowed;
    }

    const endIdx = this.viewEndIdx;
    const startIdx = Math.max(this.buffer.oldestIndex, endIdx - this.windowSize + 1);
    const count = endIdx - startIdx + 1;

    const [curYMin, curYMax] = this.computeAxisBounds('left', startIdx, endIdx, this.yMin, this.yMax);
    const [curY2Min, curY2Max] = this.computeAxisBounds('right', startIdx, endIdx, this.y2Min, this.y2Max);

    const yRangeLeft = curYMax - curYMin;
    const yRangeRight = curY2Max - curY2Min;

    ctx.strokeStyle = '#21262d';
    ctx.fillStyle = '#8b949e';
    ctx.font = '11px monospace';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;

    const ySteps = 5;
    for (let i = 0; i <= ySteps; i++) {
      const ratio = i / ySteps;
      const y = padding.top + ratio * plotH;

      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotW, y);
      ctx.stroke();

      const leftVal = curYMax - ratio * yRangeLeft;
      ctx.textAlign = 'right';
      ctx.fillText(this.formatTick(leftVal, yRangeLeft), padding.left - 8, y);

      const rightVal = curY2Max - ratio * yRangeRight;
      ctx.textAlign = 'left';
      ctx.fillText(this.formatTick(rightVal, yRangeRight), padding.left + plotW + 8, y);
    }

    ctx.fillStyle = '#c9d1d9';
    ctx.font = '600 12px "Hornet", system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.yLabel) {
      ctx.save();
      ctx.translate(18, padding.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(this.yLabel, 0, 0);
      ctx.restore();
    }

    if (this.y2Label) {
      ctx.save();
      ctx.translate(width - 18, padding.top + plotH / 2);
      ctx.rotate(Math.PI / 2);
      ctx.fillText(this.y2Label, 0, 0);
      ctx.restore();
    }

    if (this.xLabel) {
      ctx.fillText(this.xLabel, padding.left + plotW / 2, height - 12);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padding.left, padding.top, plotW, plotH);
    ctx.clip();

    const mapYLeft = (v) => padding.top + plotH - ((v - curYMin) / yRangeLeft) * plotH;
    const mapYRight = (v) => padding.top + plotH - ((v - curY2Min) / yRangeRight) * plotH;

    for (let i = 0; i < this.setLines.length; i++) {
      const line = this.setLines[i];
      if (!line.value || line.value === 0) continue;

      const mapY = line.axis === 'right' ? mapYRight : mapYLeft;
      const y = mapY(line.value);

      if (y < padding.top || y > padding.top + plotH) continue;

      ctx.save();
      ctx.strokeStyle = line.color;
      ctx.lineWidth = line.width;
      ctx.setLineDash(line.dash);

      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotW, y);
      ctx.stroke();

      if (line.label) {
        ctx.setLineDash([]);
        ctx.font = '600 10px monospace';
        const textWidth = ctx.measureText(line.label).width;
        const labelX = line.axis === 'right'
          ? padding.left + plotW - textWidth - 10
          : padding.left + 6;

        ctx.fillStyle = 'rgba(22, 27, 34, 0.85)';
        ctx.fillRect(labelX - 3, y - 14, textWidth + 6, 13);

        ctx.fillStyle = line.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(line.label, labelX, y - 2);
      }
      ctx.restore();
    }

    for (let s = 0; s < this.seriesConfig.length; s++) {
      const cfg = this.seriesConfig[s];
      if (!cfg.visible) continue;

      const mapY = cfg.axis === 'right' ? mapYRight : mapYLeft;

      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = cfg.width ?? 1.5;
      ctx.beginPath();

      if (count <= plotW * 2) {
        for (let i = 0; i < count; i++) {
          const x = padding.left + (i / (this.windowSize - 1)) * plotW;
          const y = mapY(this.buffer.getValue(s, startIdx + i));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        const bucketSize = count / plotW;
        for (let px = 0; px < plotW; px++) {
          const bStart = startIdx + Math.floor(px * bucketSize);
          const bEnd = Math.min(endIdx, startIdx + Math.floor((px + 1) * bucketSize));

          let minV = Infinity;
          let maxV = -Infinity;
          for (let j = bStart; j <= bEnd; j++) {
            const v = this.buffer.getValue(s, j);
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }

          const x = padding.left + px;
          if (px === 0) ctx.moveTo(x, mapY(minV));
          else ctx.lineTo(x, mapY(minV));
          ctx.lineTo(x, mapY(maxV));
        }
      }
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#8b949e';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xTicks = 5;
    for (let i = 0; i <= xTicks; i++) {
      const ratio = i / xTicks;
      const idx = Math.round(startIdx + ratio * (count - 1));
      if (idx >= this.buffer.oldestIndex && idx <= this.buffer.newestIndex) {
        const x = padding.left + ratio * plotW;
        const date = new Date(this.buffer.getTime(idx));
        const timeStr = date.toTimeString().split(' ')[0] + '.' + String(date.getMilliseconds()).padStart(3, '0');
        ctx.fillText(timeStr, x, padding.top + plotH + 8);
      }
    }

    if (this.hoverX !== null && this.hoverX >= padding.left && this.hoverX <= padding.left + plotW) {
      const ratio = (this.hoverX - padding.left) / plotW;
      const hoverIdx = Math.round(startIdx + ratio * (this.windowSize - 1));

      if (hoverIdx >= startIdx && hoverIdx <= endIdx) {
        const snapX = padding.left + ((hoverIdx - startIdx) / (this.windowSize - 1)) * plotW;

        ctx.strokeStyle = 'rgba(201, 209, 217, 0.3)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(snapX, padding.top);
        ctx.lineTo(snapX, padding.top + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const visibleSeries = [];
        for (let s = 0; s < this.seriesConfig.length; s++) {
          const cfg = this.seriesConfig[s];
          if (!cfg.visible) continue;

          const val = this.buffer.getValue(s, hoverIdx);
          const mapY = cfg.axis === 'right' ? mapYRight : mapYLeft;
          const snapY = mapY(val);

          ctx.fillStyle = cfg.color;
          ctx.beginPath();
          ctx.arc(snapX, snapY, 3.5, 0, Math.PI * 2);
          ctx.fill();

          visibleSeries.push({ name: cfg.name, color: cfg.color, val, unit: cfg.unit });
        }

        if (visibleSeries.length > 0) {
          const boxW = 195;
          const boxH = 12 + visibleSeries.length * 18;
          const boxX = (snapX + 12 + boxW > padding.left + plotW) ? snapX - boxW - 12 : snapX + 12;
          const boxY = padding.top + 10;

          ctx.fillStyle = 'rgba(13, 17, 23, 0.9)';
          ctx.strokeStyle = '#30363d';
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.strokeRect(boxX, boxY, boxW, boxH);

          ctx.font = '12px monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';

          visibleSeries.forEach((item, idx) => {
            const rowY = boxY + 14 + idx * 18;
            ctx.fillStyle = item.color;
            ctx.fillRect(boxX + 8, rowY - 4, 8, 8);
            ctx.fillStyle = '#f0f6fc';
            const unitSuffix = item.unit ? ` ${item.unit}` : '';
            ctx.fillText(`${item.name}: ${item.val.toFixed(1)}${unitSuffix}`, boxX + 22, rowY);
          });
        }
      }
    }
  }
}


const SERIES_CONFIG = [
  { name: 'Temperature 1', color: '#d5682e', axis: 'left', unit: '°C', width: 4.5},
  { name: 'Temperature 2', color: '#3fb950', axis: 'left', unit: '°C', width: 2.5, dash: [6, 4]},
  { name: 'Pressure', color: '#58a6ff', axis: 'right', unit: 'PSI', width: 1.5}
];

const BUFFER_CAPACITY = 200_000;
const buffer = new MultiRingBuffer(BUFFER_CAPACITY, SERIES_CONFIG.length);
const canvas = document.getElementById('chart');
const graph = new MultiRealtimeGraph(canvas, buffer, SERIES_CONFIG, {
  autoScaleY: true, 
  yMin: 0,
  yMax: 1000,
  yLabel: 'Temperature (°C)',
  y2Min: 0,
  y2Max: 1000,
  y2Label: 'Pressure (PSI)',
  xLabel: 'Timestamp (Local Time)',
  windowSize: 600,
  setLines: [
    { value: 850, axis: 'left', color: '#f85149', label: 'Set Temperature' },
    { value: 950, axis: 'right', color: '#2237d2', dash: [3, 3], label: 'Set Pressure' },
    { value: 0, axis: 'left', color: '#8b949e', label: 'Disabled Setpoint' }
  ]
});

const legendEl = document.getElementById('legend');
SERIES_CONFIG.forEach((cfg, idx) => {
  const item = document.createElement('div');
  item.className = 'legend-item';
  const sideTag = cfg.axis === 'right' ? 'R' : 'L';
  item.innerHTML = `<span class="swatch" style="background:${cfg.color}"></span><span>${cfg.name} (${sideTag})</span>`;
  item.addEventListener('click', () => {
    graph.seriesConfig[idx].visible = !graph.seriesConfig[idx].visible;
    item.classList.toggle('hidden', !graph.seriesConfig[idx].visible);
  });
  legendEl.appendChild(item);
});

const resumeBtn = document.getElementById('resumeBtn');
const statusBadge = document.getElementById('statusBadge');
const statsBadge = document.getElementById('statsBadge');

graph.onStateChange = () => {
  resumeBtn.disabled = graph.isFollowing;
  statusBadge.textContent = graph.isFollowing ? 'LIVE' : 'PAUSED (HISTORY)';
  statusBadge.style.color = graph.isFollowing ? '#3fb950' : '#d29922';
};

resumeBtn.addEventListener('click', () => graph.enableFollow());

let phase = 0;
const sampleTuple = new Float32Array(SERIES_CONFIG.length);

setInterval(() => {
  fetch("/read_graph_data")
    .then(response => response.json()) 
    .then(data => {
      const parsedGraphData = typeof data.reading_graph_data === 'string'
        ? JSON.parse(data.reading_graph_data)
        : data.reading_graph_data;

      buffer.pushNow([
        Number(parsedGraphData[1]),
        Number(parsedGraphData[2]),
        Number(parsedGraphData[3])
      ]);
    })
    .catch(error => {
      console.error(error);
    });
}, 1000);

let frameCount = 0;
function renderLoop() {
  graph.render();
  if (++frameCount % 15 === 0) {
    statsBadge.textContent = `Buffered: ${buffer.size.toLocaleString()} | Window: ${graph.windowSize.toLocaleString()}`;
  }
  requestAnimationFrame(renderLoop);
}

requestAnimationFrame(renderLoop);